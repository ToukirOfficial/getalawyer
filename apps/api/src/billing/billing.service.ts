import { ConflictException, Inject, Injectable, Logger } from "@nestjs/common";
import type { CardDto, CardSetupDto, LinkDto, PayoutsDto } from "@gal/shared";
import { AuditService } from "../common/audit.service.js";
import type { FirmUser } from "../common/decorators.js";
import { APP_CONFIG, type AppConfig } from "../config.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { BookingsService } from "../bookings/bookings.service.js";
import { StripeService } from "../stripe/stripe.service.js";

/** Where Stripe sends the owner back to after its set-up pages. A fixed list, never free text. */
const RETURN_PATHS = { onboarding: "/portal/onboarding?step=payouts", payouts: "/portal/payouts" };
export type ReturnTo = keyof typeof RETURN_PATHS;

/** Payouts (Stripe Express) and the card that pays the monthly fee invoice. Owner only. */
@Injectable()
export class BillingService {
  private readonly logger = new Logger("Billing");

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(StripeService) private readonly stripe: StripeService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(BookingsService) private readonly bookings: BookingsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private async firm(user: FirmUser) {
    const firm = await this.db.firm.findUniqueOrThrow({
      where: { id: user.firmId },
      select: {
        id: true,
        name: true,
        stripeAccountId: true,
        payoutsReady: true,
        stripeCustomerId: true,
        cardBrand: true,
        cardLast4: true,
      },
    });
    const owner = await this.db.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { email: true },
    });
    return { ...firm, email: owner.email };
  }

  async payouts(user: FirmUser): Promise<PayoutsDto> {
    const firm = await this.firm(user);
    return { started: firm.stripeAccountId !== null, ready: firm.payoutsReady };
  }

  /** Opens (or re-opens) Stripe's set-up pages for the firm's payout account. */
  async startPayouts(user: FirmUser, returnTo: ReturnTo): Promise<LinkDto> {
    const firm = await this.firm(user);
    let accountId = firm.stripeAccountId;
    if (!accountId) {
      accountId = await this.stripe.createConnectAccount(firm);
      await this.db.firm.update({ where: { id: firm.id }, data: { stripeAccountId: accountId } });
    }
    const back = `${this.config.publicUrl}${RETURN_PATHS[returnTo]}`;
    return { url: await this.stripe.onboardingLink(accountId, back) };
  }

  /** Asks Stripe whether the firm can be paid. Called when the owner comes back from Stripe. */
  async refreshPayouts(user: FirmUser): Promise<PayoutsDto> {
    const firm = await this.firm(user);
    if (!firm.stripeAccountId) return { started: false, ready: false };
    await this.setPayoutsReady(
      firm.stripeAccountId,
      await this.stripe.payoutsReady(firm.stripeAccountId),
      user,
    );
    return this.payouts(user);
  }

  async dashboard(user: FirmUser): Promise<LinkDto> {
    const firm = await this.firm(user);
    if (!firm.stripeAccountId || !firm.payoutsReady) {
      throw new ConflictException("Finish payout set-up first");
    }
    return { url: await this.stripe.dashboardLink(firm.stripeAccountId) };
  }

  async card(user: FirmUser): Promise<CardDto> {
    const firm = await this.firm(user);
    return {
      card:
        firm.cardBrand && firm.cardLast4 ? { brand: firm.cardBrand, last4: firm.cardLast4 } : null,
    };
  }

  private async customerId(user: FirmUser): Promise<string> {
    const firm = await this.firm(user);
    if (firm.stripeCustomerId) return firm.stripeCustomerId;
    const id = await this.stripe.createCustomer(firm);
    await this.db.firm.update({ where: { id: firm.id }, data: { stripeCustomerId: id } });
    return id;
  }

  async cardSetup(user: FirmUser): Promise<CardSetupDto> {
    const clientSecret = await this.stripe.createCardSetup(await this.customerId(user));
    return {
      clientSecret,
      publishableKey: clientSecret ? this.config.stripePublishableKey : null,
    };
  }

  /** Stores which card pays the invoices. Only the brand and last four digits are kept here. */
  async confirmCard(user: FirmUser, setupIntentId: string): Promise<CardDto> {
    const card = await this.stripe.confirmCardSetup(await this.customerId(user), setupIntentId);
    await this.db.$transaction(async (tx) => {
      await tx.firm.update({
        where: { id: user.firmId },
        data: {
          stripePaymentMethodId: card.paymentMethodId,
          cardBrand: card.brand,
          cardLast4: card.last4,
        },
      });
      await this.audit.log(
        {
          actor: user,
          action: "firm.card_saved",
          entity: "Firm",
          entityId: user.firmId,
          firmId: user.firmId,
          after: { brand: card.brand, last4: card.last4 },
        },
        tx,
      );
    });
    return this.card(user);
  }

  private async setPayoutsReady(accountId: string, ready: boolean, actor: FirmUser | null) {
    const firm = await this.db.firm.findUnique({
      where: { stripeAccountId: accountId },
      select: { id: true, payoutsReady: true },
    });
    if (!firm || firm.payoutsReady === ready) return;
    await this.db.$transaction(async (tx) => {
      // Identity check (PRD 5.10): the name on the verified payout account. Stand-in until the
      // live Stripe account is read: the owner's name from sign-up.
      const owner = ready
        ? await tx.firmMember.findFirst({
            where: { firmId: firm.id, role: "owner", removedAt: null },
            select: { user: { select: { name: true } } },
          })
        : null;
      await tx.firm.update({
        where: { id: firm.id },
        data: { payoutsReady: ready, ...(owner ? { payoutName: owner.user.name } : {}) },
      });
      await this.audit.log(
        {
          actor,
          action: "firm.payouts_changed",
          entity: "Firm",
          entityId: firm.id,
          firmId: firm.id,
          before: { payoutsReady: firm.payoutsReady },
          after: { payoutsReady: ready },
        },
        tx,
      );
    });
  }

  /** Stripe webhook. The signature is checked first; a repeated event is dropped. */
  async webhook(rawBody: Buffer | undefined, signature: string | undefined): Promise<void> {
    const event = this.stripe.webhookEvent(rawBody, signature);
    const seen = await this.db.webhookEvent.findUnique({
      where: { provider_eventId: { provider: "stripe", eventId: event.id } },
    });
    if (seen) {
      this.logger.log(`Stripe event ${event.id} was already handled`);
      return;
    }
    if (event.type === "account.updated") {
      const account = event.data.object;
      await this.setPayoutsReady(
        account.id,
        account.details_submitted && account.charges_enabled && account.payouts_enabled,
        null,
      );
    }
    if (event.type === "payment_intent.succeeded") {
      await this.bookings.paid(event.data.object.id);
    }
    // Recorded last: if the work above fails, Stripe's retry is handled, not dropped.
    await this.db.webhookEvent
      .create({ data: { provider: "stripe", eventId: event.id, type: event.type } })
      .catch(() => undefined);
  }
}
