import { randomBytes } from "node:crypto";
import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import Stripe from "stripe";
import { APP_CONFIG, type AppConfig } from "../config.js";

export interface SavedCard {
  paymentMethodId: string;
  brand: string;
  last4: string;
}

const STAND_IN = "standin";

/**
 * The only place that talks to Stripe. With no Stripe key (local work and tests) it answers
 * from a stand-in so the screens still work; production refuses to start without a key.
 */
@Injectable()
export class StripeService {
  private readonly client: Stripe | null;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.client = config.stripeSecretKey ? new Stripe(config.stripeSecretKey) : null;
  }

  get standIn(): boolean {
    return this.client === null;
  }

  /** A Stripe Express account for the firm: Stripe collects the bank and identity details. */
  async createConnectAccount(firm: { id: string; name: string; email: string }): Promise<string> {
    if (!this.client) return `acct_${STAND_IN}_${randomBytes(8).toString("hex")}`;
    const account = await this.client.accounts.create({
      type: "express",
      country: "GB",
      email: firm.email,
      business_profile: { name: firm.name },
      capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
      metadata: { firmId: firm.id },
    });
    return account.id;
  }

  /** The Stripe-hosted set-up page. The firm comes back to `returnUrl`. */
  async onboardingLink(accountId: string, returnUrl: string): Promise<string> {
    if (!this.client) return returnUrl;
    const link = await this.client.accountLinks.create({
      account: accountId,
      type: "account_onboarding",
      return_url: returnUrl,
      refresh_url: returnUrl,
    });
    return link.url;
  }

  async payoutsReady(accountId: string): Promise<boolean> {
    if (!this.client) return true;
    const account = await this.client.accounts.retrieve(accountId);
    return account.details_submitted && account.charges_enabled && account.payouts_enabled;
  }

  async dashboardLink(accountId: string): Promise<string> {
    if (!this.client) return "https://dashboard.stripe.com/test";
    return (await this.client.accounts.createLoginLink(accountId)).url;
  }

  /** The customer that pays the monthly fee invoice. */
  async createCustomer(firm: { id: string; name: string; email: string }): Promise<string> {
    if (!this.client) return `cus_${STAND_IN}_${randomBytes(8).toString("hex")}`;
    const customer = await this.client.customers.create({
      name: firm.name,
      email: firm.email,
      metadata: { firmId: firm.id },
    });
    return customer.id;
  }

  /** Starts saving a card. Null in stand-in mode: there is no Stripe form to show. */
  async createCardSetup(customerId: string): Promise<string | null> {
    if (!this.client) return null;
    const intent = await this.client.setupIntents.create({
      customer: customerId,
      usage: "off_session",
      allowed_payment_method_types: ["card"],
    });
    return intent.client_secret;
  }

  /** Reads the saved card from Stripe: the browser's word is never taken for it. */
  async confirmCardSetup(customerId: string, setupIntentId: string): Promise<SavedCard> {
    if (!this.client) {
      return { paymentMethodId: `pm_${STAND_IN}`, brand: "visa", last4: "4242" };
    }
    const intent = await this.client.setupIntents.retrieve(setupIntentId, {
      expand: ["payment_method"],
    });
    const method = intent.payment_method;
    if (
      intent.customer !== customerId ||
      intent.status !== "succeeded" ||
      !method ||
      typeof method === "string" ||
      !method.card
    ) {
      throw new BadRequestException("The card was not saved. Please try again.");
    }
    await this.client.customers.update(customerId, {
      invoice_settings: { default_payment_method: method.id },
    });
    return { paymentMethodId: method.id, brand: method.card.brand, last4: method.card.last4 };
  }

  /** Checks the signature on the exact bytes Stripe sent. Throws if it does not match. */
  webhookEvent(rawBody: Buffer | undefined, signature: string | undefined): Stripe.Event {
    const secret = this.config.stripeWebhookSecret;
    if (!this.client || !secret || !rawBody || !signature) {
      throw new BadRequestException("Webhook not accepted");
    }
    try {
      return this.client.webhooks.constructEvent(rawBody, signature, secret);
    } catch {
      throw new BadRequestException("Webhook not accepted");
    }
  }
}
