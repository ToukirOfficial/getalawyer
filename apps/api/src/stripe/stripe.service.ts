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

  /**
   * A client's payment for a booking: a destination charge (PRD 4). The money goes to the
   * firm's account and our fee stays behind as the application fee. Card details are typed
   * into Stripe's form and never reach this server.
   */
  async createPayment(input: {
    accountId: string;
    amountPence: number;
    applicationFeePence: number;
    description: string;
    receiptEmail: string;
    metadata: Record<string, string>;
    /** Talk now: the card is held now and charged only when the call starts (PRD 5.4.2). */
    hold?: boolean;
  }): Promise<{ id: string; clientSecret: string | null }> {
    if (!this.client) {
      return { id: `pi_${STAND_IN}_${randomBytes(12).toString("hex")}`, clientSecret: null };
    }
    const intent = await this.client.paymentIntents.create({
      amount: input.amountPence,
      currency: "gbp",
      automatic_payment_methods: { enabled: true },
      ...(input.hold ? { capture_method: "manual" as const } : {}),
      ...(input.applicationFeePence > 0
        ? { application_fee_amount: input.applicationFeePence }
        : {}),
      on_behalf_of: input.accountId,
      transfer_data: { destination: input.accountId },
      description: input.description,
      receipt_email: input.receiptEmail,
      metadata: input.metadata,
    });
    return { id: intent.id, clientSecret: intent.client_secret };
  }

  /** Asks Stripe what was paid. The browser's word is never taken for it. */
  async paidPence(paymentIntentId: string): Promise<number> {
    if (!this.client) return paymentIntentId.startsWith(`pi_${STAND_IN}_`) ? Infinity : 0;
    const intent = await this.client.paymentIntents.retrieve(paymentIntentId);
    return intent.status === "succeeded" ? intent.amount_received : 0;
  }

  /** What is held on the card and not yet taken. The browser's word is never taken for it. */
  async heldPence(paymentIntentId: string): Promise<number> {
    if (!this.client) return paymentIntentId.startsWith(`pi_${STAND_IN}_`) ? Infinity : 0;
    const intent = await this.client.paymentIntents.retrieve(paymentIntentId);
    return intent.status === "requires_capture" ? intent.amount_capturable : 0;
  }

  /** Takes the held money: the call has started. Safe to ask twice. */
  async capturePayment(paymentIntentId: string): Promise<void> {
    if (!this.client) return;
    const intent = await this.client.paymentIntents.retrieve(paymentIntentId);
    if (intent.status === "succeeded") return;
    await this.client.paymentIntents.capture(paymentIntentId);
  }

  /** Drops a payment the client never finished, or lets go of a card hold. */
  async cancelPayment(paymentIntentId: string): Promise<void> {
    if (!this.client) return;
    await this.client.paymentIntents.cancel(paymentIntentId);
  }

  /**
   * Gives money back to the client: taken back from the firm, with the same share of our fee
   * returned (Stripe works the share out). No amount = everything that is left.
   */
  async refundPayment(paymentIntentId: string, amountPence?: number): Promise<void> {
    if (!this.client) return;
    await this.client.refunds.create({
      payment_intent: paymentIntentId,
      ...(amountPence === undefined ? {} : { amount: amountPence }),
      reverse_transfer: true,
      refund_application_fee: true,
    });
  }

  /** Gives our fee back to the firm when it keeps the client's money but owes us nothing. */
  async returnFee(paymentIntentId: string): Promise<void> {
    if (!this.client) return;
    const intent = await this.client.paymentIntents.retrieve(paymentIntentId, {
      expand: ["latest_charge"],
    });
    const charge = intent.latest_charge;
    if (!charge || typeof charge === "string" || !charge.application_fee) return;
    const fee =
      typeof charge.application_fee === "string"
        ? charge.application_fee
        : charge.application_fee.id;
    await this.client.applicationFees.createRefund(fee);
  }

  /**
   * Charges the firm's saved card for a monthly invoice, with nobody at the screen. The key
   * makes a repeat of the same try safe: Stripe answers with the first result, not a new charge.
   */
  async chargeInvoice(input: {
    customerId: string | null;
    paymentMethodId: string | null;
    amountPence: number;
    description: string;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
    if (!input.customerId || !input.paymentMethodId) {
      return { ok: false, reason: "There is no card on file." };
    }
    if (!this.client) return { ok: true, id: `pi_${STAND_IN}_${randomBytes(12).toString("hex")}` };
    try {
      const intent = await this.client.paymentIntents.create(
        {
          amount: input.amountPence,
          currency: "gbp",
          customer: input.customerId,
          payment_method: input.paymentMethodId,
          off_session: true,
          confirm: true,
          description: input.description,
          metadata: input.metadata,
        },
        { idempotencyKey: input.idempotencyKey },
      );
      return intent.status === "succeeded"
        ? { ok: true, id: intent.id }
        : { ok: false, reason: "The bank did not approve the payment." };
    } catch (error) {
      // A declined card is an answer, not a fault. Anything else is retried by the queue.
      if (error instanceof Stripe.errors.StripeCardError) {
        return { ok: false, reason: error.message.slice(0, 300) };
      }
      throw error;
    }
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
