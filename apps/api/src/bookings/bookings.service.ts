import { randomInt } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import {
  type BookingCalendarQuery,
  type BookingDetailDto,
  type BookingLinkDto,
  type BookingQuery,
  type BookingRowDto,
  type BookingTokenDto,
  type CheckoutDto,
  type CheckoutInput,
  type ClientBookingDto,
  FEE_DISCLOSURE,
  type MyDayDto,
  type Page,
  type ReviewDto,
  SERVICE_MODE_LABELS,
} from "@gal/shared";
import { AvailabilityService } from "../availability/availability.service.js";
import type { FirmUser } from "../common/decorators.js";
import { APP_CONFIG, type AppConfig } from "../config.js";
import { listedFirm, listedLawyer, listedService } from "../directory/directory.service.js";
import { canAppeal } from "../rules/billing.js";
import type { Prisma } from "../generated/prisma/client.js";
import { LegalService } from "../legal/legal.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { PushService } from "../push/push.service.js";
import { NOT_A_CLIENT_STATUSES } from "../rules/booking-status.js";
import { decideCancel, freeUntil } from "../rules/cancellation.js";
import { decideFee } from "../rules/fees.js";
import { CALL_OPENS_MINUTES } from "../rules/video-call.js";
import { addDays, fromLondon, toLondon } from "../rules/london-time.js";
import { SettingsService } from "../settings/settings.service.js";
import { StripeService } from "../stripe/stripe.service.js";
import { hashToken, linkToken } from "./booking-link.js";
import { pounds, when as formatWhen } from "./text.js";

/** How long a slot is held while the client pays. */
const HOLD_MINUTES = 10;
const PAGE_SIZE = 20;
const NO_ONE = "00000000-0000-0000-0000-000000000000";
/** No 0, O, 1, I or L: the reference is read out over the phone. */
const REFERENCE_LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const SLOT_TAKEN = "That time has just been taken. Please pick another time.";

const minutesBetween = (start: Date, end: Date): number =>
  Math.round((end.getTime() - start.getTime()) / 60_000);

export const lawyerName = {
  select: { id: true, member: { select: { user: { select: { name: true } } } } },
};
export const rowInclude = { lawyer: lawyerName } satisfies Prisma.BookingInclude;
type Row = Prisma.BookingGetPayload<{ include: typeof rowInclude }>;

export const toRow = (booking: Row): BookingRowDto => ({
  id: booking.id,
  reference: booking.reference,
  status: booking.status,
  type: booking.type,
  mode: booking.mode,
  source: booking.source,
  startsAt: booking.startsAt.toISOString(),
  endsAt: booking.endsAt.toISOString(),
  serviceName: booking.serviceName,
  clientName: booking.clientName,
  lawyer: { id: booking.lawyer.id, name: booking.lawyer.member.user.name },
  priceType: booking.priceType,
  pricePence: booking.pricePence,
  chargedPence: booking.chargedPence,
});

export const mapUrl = (address: string | null): string | null =>
  address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}` : null;

export const toReview = (
  review: { rating: number; comment: string | null; createdAt: Date } | null,
): ReviewDto | null =>
  review
    ? { rating: review.rating, comment: review.comment, at: review.createdAt.toISOString() }
    : null;

export const detailInclude = {
  ...rowInclude,
  payment: true,
  feeAppeal: true,
  refunds: { orderBy: { createdAt: "asc" } },
  review: true,
  events: { orderBy: { createdAt: "asc" } },
  disputes: { select: { id: true, status: true, createdAt: true }, orderBy: { createdAt: "desc" } },
} satisfies Prisma.BookingInclude;
export type DetailRow = Prisma.BookingGetPayload<{ include: typeof detailInclude }>;

/** Everything the firm (and the platform team) sees about one booking. */
export function toDetail(booking: DetailRow): BookingDetailDto {
  return {
    ...toRow(booking),
    clientEmail: booking.clientEmail,
    clientPhone: booking.clientPhone,
    summary: booking.summary,
    officeAddress: booking.officeAddress,
    isNewClient: booking.isNewClient,
    feeType: booking.feeType,
    feePence: booking.feePence,
    applicationFeePence: booking.applicationFeePence,
    invoiceFeePence: booking.invoiceFeePence,
    feeStatus: booking.feeStatus,
    payment: booking.payment
      ? {
          amountPence: booking.payment.amountPence,
          refundedPence: booking.payment.refundedPence,
          feeReversedPence: booking.payment.feeReversedPence,
        }
      : null,
    appeal: booking.feeAppeal
      ? {
          status: booking.feeAppeal.status,
          note: booking.feeAppeal.note,
          at: booking.feeAppeal.createdAt.toISOString(),
          reason: booking.feeAppeal.reason,
          decidedAt: booking.feeAppeal.decidedAt?.toISOString() ?? null,
        }
      : null,
    canAppeal: canAppeal({
      feeType: booking.feeType,
      feeStatus: booking.feeStatus,
      bookedAt: booking.createdAt,
      hasAppeal: booking.feeAppeal !== null,
      now: new Date(),
    }),
    refunds: booking.refunds.map((refund) => ({
      at: refund.createdAt.toISOString(),
      amountPence: refund.amountPence,
      reason: refund.reason,
      automatic: refund.byUserId === null,
    })),
    timeline: booking.events.map((event) => ({
      at: event.createdAt.toISOString(),
      type: event.type,
      note: event.note,
    })),
    createdAt: booking.createdAt.toISOString(),
    cancelledBy: booking.cancelledBy,
    cancelReason: booking.cancelReason,
    review: toReview(booking.review),
    // Talk now starts at once: there is nothing to cancel ahead of time.
    canCancel: booking.status === "confirmed" && booking.type === "scheduled",
    // A video call marks itself, from who joined the room.
    canMarkOutcome:
      booking.status === "confirmed" && booking.mode !== "video" && booking.startsAt <= new Date(),
    clientJoinedAt: booking.clientJoinedAt?.toISOString() ?? null,
    lawyerJoinedAt: booking.lawyerJoinedAt?.toISOString() ?? null,
    disputeOpen: booking.disputes.some((dispute) => dispute.status !== "resolved"),
  };
}

/** The database refused a second live booking over the same time for a lawyer. */
export const isOverlap = (error: unknown): boolean => {
  const text = `${(error as Error)?.message ?? ""} ${JSON.stringify((error as { meta?: unknown })?.meta ?? "")}`;
  return text.includes("Booking_no_overlap") || text.includes("23P01");
};

/** iCalendar text: commas, semicolons, backslashes and new lines are escaped. */
export const icsText = (value: string): string =>
  value
    .replaceAll("\\", "\\\\")
    .replaceAll(/([,;])/g, "\\$1")
    .replaceAll(/\r?\n/g, "\\n");
export const icsTime = (date: Date): string => date.toISOString().replaceAll(/[-:]|\.\d{3}/g, "");

/**
 * Booking an appointment (PRD W5). A client picks a slot, it is held while they pay, and the
 * booking exists only once the money has arrived (or at once when nothing is owed). The fee is
 * decided when the checkout starts and never changes afterwards (PRD 5.8).
 */
@Injectable()
export class BookingsService {
  private readonly logger = new Logger("Bookings");

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AvailabilityService) private readonly availability: AvailabilityService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(LegalService) private readonly legal: LegalService,
    @Inject(StripeService) private readonly stripe: StripeService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(PushService) private readonly push: PushService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  linkToken(reference: string): string {
    return linkToken(this.config.jwtSecret, reference);
  }

  private bookingUrl(reference: string): string {
    return this.notifications.link(`/booking/${this.linkToken(reference)}`);
  }

  // ── Client: start, pay, confirm ───────────────────────────────────────────────────────────

  async start(slug: string, input: CheckoutInput, ip: string): Promise<CheckoutDto> {
    const service = await this.db.service.findFirst({
      where: { ...listedService, id: input.serviceId, firm: { slug, ...listedFirm } },
      include: {
        area: { select: { crisis: true } },
        firm: {
          select: {
            id: true,
            name: true,
            stripeAccountId: true,
            payoutsReady: true,
            bufferMinutes: true,
            windowDays: true,
            minNoticeMinutes: true,
          },
        },
        lawyers: {
          where: { lawyer: listedLawyer },
          select: { lawyerId: true },
          orderBy: { lawyer: { createdAt: "asc" } },
        },
      },
    });
    if (!service) throw new NotFoundException("Service not found");
    const { firm } = service;
    if (!service.modes.includes(input.mode)) {
      throw new BadRequestException("This service is not offered that way.");
    }
    if (service.area.crisis && !input.crisisAccepted) {
      throw new BadRequestException("Please confirm that this is not an emergency.");
    }
    let lawyerIds = service.lawyers.map((link) => link.lawyerId);
    if (input.lawyerId) {
      if (!lawyerIds.includes(input.lawyerId)) throw new NotFoundException("Lawyer not found");
      lawyerIds = [input.lawyerId];
    }
    const chargedPence =
      service.priceType === "free"
        ? 0
        : service.priceType === "deposit"
          ? (service.depositPence ?? service.pricePence)
          : service.pricePence;
    if (chargedPence > 0 && !(firm.stripeAccountId && firm.payoutsReady)) {
      throw new ConflictException("This firm cannot take payments at the moment.");
    }

    const now = new Date();
    const start = new Date(input.start);
    const end = new Date(start.getTime() + service.durationMinutes * 60_000);
    const [settings, termsVersion, privacyVersion] = await Promise.all([
      this.settings.get(),
      this.legal.currentVersion("terms"),
      this.legal.currentVersion("privacy"),
    ]);

    // Someone who starts again lets go of the slot they were holding at this firm. Matched on
    // the address too, so knowing a person's email is not enough to drop their hold.
    await this.release({ firmId: firm.id, clientEmail: input.email, ip, status: "open" });

    const checkout = await this.db.$transaction(async (tx) => {
      // One checkout at a time per lawyer: two clients cannot both be given the same slot.
      for (const id of [...lawyerIds].sort()) {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))::text AS locked`;
      }
      const day = toLondon(start).date;
      const slots = await this.availability.slots({
        firm,
        durationMinutes: service.durationMinutes,
        lawyerIds,
        from: fromLondon(day),
        to: fromLondon(addDays(day, 1)),
        now,
      });
      const slot = slots.find((free) => free.start.getTime() === start.getTime());
      if (!slot) throw new ConflictException(SLOT_TAKEN);

      // PRD 5.8.2: the same email or phone at this firm before.
      const earlier = await tx.booking.count({
        where: {
          firmId: firm.id,
          status: { notIn: [...NOT_A_CLIENT_STATUSES] },
          OR: [{ clientEmail: input.email }, { clientPhone: input.phone }],
        },
      });
      const isNewClient = earlier === 0;
      const fee = decideFee({
        source: input.source,
        isNewClient,
        priceType: service.priceType,
        pricePence: service.pricePence,
        chargedPence,
        feePercent: settings.feePercent,
        feeMinimumPence: settings.feeMinimumPence,
        processingFeePence: settings.processingFeePence,
      });
      return tx.checkout.create({
        data: {
          firmId: firm.id,
          serviceId: service.id,
          lawyerId: slot.lawyerId,
          mode: input.mode,
          startsAt: start,
          endsAt: end,
          source: input.source,
          expiresAt: new Date(now.getTime() + HOLD_MINUTES * 60_000),
          clientName: input.name,
          clientEmail: input.email,
          clientPhone: input.phone,
          summary: input.summary || null,
          isNewClient,
          priceType: service.priceType,
          pricePence: service.pricePence,
          chargedPence,
          feeType: fee.feeType,
          feePence: fee.feePence,
          applicationFeePence: fee.applicationFeePence,
          invoiceFeePence: fee.invoicePence,
          termsVersion,
          privacyVersion,
          crisisAccepted: service.area.crisis,
          ip,
        },
      });
    });

    const answer: CheckoutDto = {
      checkoutId: checkout.id,
      bookingToken: null,
      payPence: chargedPence,
      clientSecret: null,
      publishableKey: null,
      standIn: false,
      expiresAt: checkout.expiresAt.toISOString(),
    };
    if (chargedPence === 0) {
      const booking = await this.complete(checkout.id);
      return { ...answer, bookingToken: this.linkToken(booking.reference) };
    }
    try {
      const payment = await this.stripe.createPayment({
        accountId: firm.stripeAccountId!,
        amountPence: chargedPence,
        applicationFeePence: checkout.applicationFeePence,
        description: `${service.name}, ${firm.name}`,
        receiptEmail: input.email,
        metadata: { checkoutId: checkout.id, firmId: firm.id },
      });
      await this.db.checkout.update({
        where: { id: checkout.id },
        data: { stripePaymentIntentId: payment.id },
      });
      return {
        ...answer,
        clientSecret: payment.clientSecret,
        publishableKey: this.config.stripePublishableKey,
        standIn: this.stripe.standIn,
      };
    } catch (error) {
      this.logger.error(`Could not start a payment: ${(error as Error).message}`);
      await this.release({ id: checkout.id });
      throw new ConflictException("The payment could not be started. Please try again.");
    }
  }

  /** The browser says the payment is done: Stripe is asked, then the booking is made. */
  async confirm(checkoutId: string): Promise<BookingTokenDto> {
    const checkout = await this.db.checkout.findUnique({ where: { id: checkoutId } });
    if (!checkout) throw new NotFoundException("Booking not found");
    if (checkout.status === "open" && checkout.chargedPence > 0) {
      const paid = checkout.stripePaymentIntentId
        ? await this.stripe.paidPence(checkout.stripePaymentIntentId)
        : 0;
      if (paid < checkout.chargedPence) {
        throw new ConflictException("The payment has not gone through yet.");
      }
    }
    const booking = await this.complete(checkoutId);
    return { token: this.linkToken(booking.reference) };
  }

  /** Stripe's webhook: the booking is made even if the client closed the page after paying. */
  async paid(paymentIntentId: string): Promise<void> {
    const checkout = await this.db.checkout.findUnique({
      where: { stripePaymentIntentId: paymentIntentId },
      select: { id: true, status: true },
    });
    if (checkout?.status !== "open") return;
    await this.complete(checkout.id).catch((error: unknown) => {
      if (!(error instanceof ConflictException)) throw error;
    });
  }

  /**
   * Turns a checkout into a booking, once. Safe to call twice at the same moment: the second
   * caller waits for the first and gets the same booking.
   */
  private async complete(checkoutId: string): Promise<{ id: string; reference: string }> {
    let created: { id: string; reference: string } | null;
    try {
      created = await this.db.$transaction(async (tx) => {
        const claimed = await tx.checkout.updateMany({
          where: { id: checkoutId, status: "open" },
          data: { status: "completed" },
        });
        if (claimed.count === 0) return null;
        const checkout = await tx.checkout.findUniqueOrThrow({
          where: { id: checkoutId },
          include: {
            service: { select: { name: true } },
            firm: {
              select: { cutoffHours: true, offices: { orderBy: { createdAt: "asc" }, take: 1 } },
            },
          },
        });
        const reference = `GAL-${Array.from({ length: 8 }, () => REFERENCE_LETTERS[randomInt(REFERENCE_LETTERS.length)]).join("")}`;
        const [office] = checkout.firm.offices;
        const booking = await tx.booking.create({
          data: {
            reference,
            firmId: checkout.firmId,
            lawyerId: checkout.lawyerId,
            serviceId: checkout.serviceId,
            type: "scheduled",
            mode: checkout.mode,
            status: "confirmed",
            source: checkout.source,
            startsAt: checkout.startsAt,
            endsAt: checkout.endsAt,
            serviceName: checkout.service?.name ?? checkout.serviceName ?? "Appointment",
            officeAddress:
              checkout.mode === "in_person" && office
                ? [office.line1, office.line2, office.town, office.postcode]
                    .filter(Boolean)
                    .join(", ")
                : null,
            clientName: checkout.clientName,
            clientEmail: checkout.clientEmail,
            clientPhone: checkout.clientPhone,
            summary: checkout.summary,
            tokenHash: hashToken(this.linkToken(reference)),
            isNewClient: checkout.isNewClient,
            priceType: checkout.priceType,
            pricePence: checkout.pricePence,
            chargedPence: checkout.chargedPence,
            feeType: checkout.feeType,
            feePence: checkout.feePence,
            applicationFeePence: checkout.applicationFeePence,
            invoiceFeePence: checkout.invoiceFeePence,
            feeStatus: checkout.feeType === "none" ? "void" : "pending",
            cutoffHours: checkout.firm.cutoffHours,
          },
        });
        await tx.checkout.update({ where: { id: checkoutId }, data: { bookingId: booking.id } });
        await tx.bookingEvent.create({
          data: {
            bookingId: booking.id,
            firmId: booking.firmId,
            type: "booked",
            note:
              checkout.chargedPence > 0
                ? `Booked and paid ${pounds(checkout.chargedPence)}`
                : "Booked, nothing to pay",
          },
        });
        if (checkout.chargedPence > 0 && checkout.stripePaymentIntentId) {
          await tx.payment.create({
            data: {
              bookingId: booking.id,
              firmId: booking.firmId,
              stripePaymentIntentId: checkout.stripePaymentIntentId,
              amountPence: checkout.chargedPence,
              applicationFeePence: checkout.applicationFeePence,
            },
          });
        }
        const consent = { firmId: booking.firmId, email: booking.clientEmail, ip: checkout.ip };
        await tx.consent.createMany({
          data: [
            { ...consent, documentKey: "terms", version: checkout.termsVersion },
            { ...consent, documentKey: "privacy", version: checkout.privacyVersion },
            ...(checkout.crisisAccepted
              ? [{ ...consent, documentKey: "crisis_notice", version: "1" }]
              : []),
          ],
        });
        return { id: booking.id, reference };
      });
    } catch (error) {
      if (!isOverlap(error)) throw error;
      // The hold ran out and someone else took the slot: the client gets their money back.
      const refunded = await this.release({ id: checkoutId }, true);
      throw new ConflictException(
        refunded
          ? "That time has just been taken, so your payment has been refunded. Please pick another time."
          : SLOT_TAKEN,
      );
    }
    if (created) {
      await this.announce(created.id);
      return created;
    }
    const done = await this.db.checkout.findUnique({
      where: { id: checkoutId },
      select: { bookingId: true },
    });
    const booking = done?.bookingId
      ? await this.db.booking.findUnique({
          where: { id: done.bookingId },
          select: { id: true, reference: true },
        })
      : null;
    if (!booking)
      throw new ConflictException("This booking was not completed. Please start again.");
    return booking;
  }

  /**
   * Lets go of held slots. An unfinished payment is cancelled; with `refund`, a finished one
   * is given back. Returns whether money was refunded.
   */
  private async release(where: Prisma.CheckoutWhereInput, refund = false): Promise<boolean> {
    const held = await this.db.checkout.findMany({
      where: { ...where, status: { not: "completed" } },
      select: { id: true, stripePaymentIntentId: true, chargedPence: true },
    });
    if (held.length === 0) return false;
    await this.db.checkout.updateMany({
      where: { id: { in: held.map((checkout) => checkout.id) } },
      data: { status: "abandoned" },
    });
    let refunded = false;
    for (const checkout of held) {
      if (!checkout.stripePaymentIntentId) continue;
      try {
        if (refund && (await this.stripe.paidPence(checkout.stripePaymentIntentId)) > 0) {
          await this.stripe.refundPayment(checkout.stripePaymentIntentId);
          refunded = true;
        } else {
          await this.stripe.cancelPayment(checkout.stripePaymentIntentId);
        }
      } catch (error) {
        this.logger.error(
          `Checkout ${checkout.id}: could not ${refund ? "refund" : "cancel"} the payment: ${(error as Error).message}`,
        );
      }
    }
    return refunded;
  }

  /** Confirmation by email and SMS to the client (C-21), and a note to the lawyer and firm. */
  async announce(bookingId: string, kind: "booked" | "moved" = "booked"): Promise<void> {
    const booking = await this.db.booking.findUniqueOrThrow({
      where: { id: bookingId },
      include: {
        firm: { select: { name: true, phone: true } },
        lawyer: {
          select: {
            member: { select: { user: { select: { id: true, name: true, email: true } } } },
          },
        },
      },
    });
    const lawyer = booking.lawyer.member.user;
    const when = formatWhen(booking.startsAt);
    const url = this.bookingUrl(booking.reference);
    const how =
      booking.mode === "video"
        ? "Video call. The link to join is on your booking page."
        : booking.mode === "phone"
          ? `Phone call. ${lawyer.name} will call you on ${booking.clientPhone}.`
          : `In person at ${booking.officeAddress ?? "the firm's office"}.`;
    const money =
      booking.priceType === "free"
        ? "Free. Nothing to pay."
        : booking.priceType === "deposit"
          ? `Deposit paid: ${pounds(booking.chargedPence)}. The remaining ${pounds(booking.pricePence - booking.chargedPence)} is paid to the firm.`
          : `Paid: ${pounds(booking.chargedPence)}.`;
    await this.notifications.email({
      to: booking.clientEmail,
      firmId: booking.firmId,
      subject:
        kind === "moved"
          ? `Your appointment with ${booking.firm.name} has moved (${booking.reference})`
          : `Your appointment with ${booking.firm.name} is confirmed (${booking.reference})`,
      text: [
        `Hi ${booking.clientName},`,
        "",
        kind === "moved"
          ? "Your appointment has been moved. Here are the new details."
          : "Your appointment is booked.",
        "",
        `What: ${booking.serviceName} (${minutesBetween(booking.startsAt, booking.endsAt)} minutes)`,
        `When: ${when} (UK time)`,
        `With: ${lawyer.name}, ${booking.firm.name}`,
        `How: ${how}`,
        `Price: ${money}`,
        `Reference: ${booking.reference}`,
        "",
        `Your booking page: ${url}`,
        `Add it to your calendar: ${this.notifications.link(`/api/public/bookings/${this.linkToken(booking.reference)}/calendar`)}`,
        "",
        `Questions about the appointment? Call ${booking.firm.name} on ${booking.firm.phone}.`,
        "",
        "Get A Lawyer is a marketplace, not a law firm. Your legal advice comes from the firm.",
        FEE_DISCLOSURE,
        "If you or someone else is in immediate danger, call 999.",
      ].join("\n"),
    });
    await this.notifications.sms({
      to: booking.clientPhone,
      firmId: booking.firmId,
      text: `Get A Lawyer: your appointment with ${booking.firm.name} is ${kind === "moved" ? "now" : "confirmed for"} ${when} (UK time). Details: ${url}`,
    });
    // P-21: the lawyer hears about it with the app closed, unless they switched it off (P-30).
    if (await this.notifications.wantPush(lawyer.id, "booking_new"))
      await this.push.send({
        userId: lawyer.id,
        title: kind === "moved" ? "Booking moved" : "New booking",
        body: `${booking.clientName}, ${booking.serviceName}, ${when}`,
        url: `/portal/bookings/${booking.id}`,
        tag: `booking-${booking.id}`,
      });
    const managers = await this.notifications.firmManagers(booking.firmId);
    const firmPeople = await this.notifications.wantEmail(
      [lawyer.email, ...managers],
      "booking_new",
    );
    await this.notifications.emailAll(firmPeople, {
      firmId: booking.firmId,
      subject: `${kind === "moved" ? "Booking moved" : "New booking"}: ${booking.serviceName}, ${when}`,
      text: [
        `${booking.clientName} ${kind === "moved" ? "moved" : "booked"} ${booking.serviceName} with ${lawyer.name}.`,
        "",
        `When: ${when} (UK time)`,
        `How: ${SERVICE_MODE_LABELS[booking.mode]}`,
        `Reference: ${booking.reference}`,
        "",
        `Open the booking: ${this.notifications.link(`/portal/bookings/${booking.id}`)}`,
      ].join("\n"),
    });
  }

  // ── Client: the booking page ──────────────────────────────────────────────────────────────

  async byToken(token: string) {
    const booking = await this.db.booking.findUnique({
      where: { tokenHash: hashToken(token) },
      include: {
        firm: { select: { name: true, slug: true, phone: true } },
        lawyer: lawyerName,
        payment: true,
        review: true,
        rescheduledTo: { select: { reference: true } },
        disputes: { where: { status: { not: "resolved" } }, select: { id: true } },
      },
    });
    if (!booking) throw new NotFoundException("Booking not found");
    return booking;
  }

  async clientBooking(token: string): Promise<ClientBookingDto> {
    const booking = await this.byToken(token);
    const now = new Date();
    const until = freeUntil(booking.startsAt, booking.cutoffHours);
    const live = booking.status === "confirmed" && now < booking.startsAt;
    const paidPence = booking.payment
      ? booking.payment.amountPence - booking.payment.refundedPence
      : 0;
    return {
      reference: booking.reference,
      status: booking.status,
      mode: booking.mode,
      startsAt: booking.startsAt.toISOString(),
      endsAt: booking.endsAt.toISOString(),
      serviceName: booking.serviceName,
      firm: booking.firm,
      lawyerName: booking.lawyer.member.user.name,
      officeAddress: booking.officeAddress,
      mapUrl: mapUrl(booking.officeAddress),
      clientName: booking.clientName,
      clientEmail: booking.clientEmail,
      clientPhone: booking.clientPhone,
      priceType: booking.priceType,
      pricePence: booking.pricePence,
      paidPence,
      remainingPence:
        booking.priceType === "deposit" ? booking.pricePence - booking.chargedPence : 0,
      refundedPence: booking.payment?.refundedPence ?? 0,
      freeUntil: until.toISOString(),
      canCancel: live,
      cancelRefundPence: decideCancel({
        by: "client",
        now,
        startsAt: booking.startsAt,
        cutoffHours: booking.cutoffHours,
        paidPence,
        feeHeldPence: 0,
      }).refundPence,
      canReschedule: live && now <= until && booking.serviceId !== null,
      cancelledBy: booking.cancelledBy,
      movedToToken: booking.rescheduledTo ? this.linkToken(booking.rescheduledTo.reference) : null,
      callOpensAt:
        booking.mode === "video" &&
        (booking.status === "confirmed" || booking.status === "in_progress")
          ? new Date(booking.startsAt.getTime() - CALL_OPENS_MINUTES * 60_000).toISOString()
          : null,
      canReview: booking.status === "completed" && !booking.review,
      review: toReview(booking.review),
      reported: booking.disputes.length > 0,
    };
  }

  /** The calendar file (.ics) for the appointment. */
  async calendarFile(token: string): Promise<string> {
    const booking = await this.byToken(token);
    const where =
      booking.mode === "in_person"
        ? (booking.officeAddress ?? booking.firm.name)
        : booking.mode === "video"
          ? "Video call"
          : "Phone call";
    return [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Get A Lawyer//Bookings//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      `UID:${booking.reference}@getalawyer`,
      `DTSTAMP:${icsTime(booking.createdAt)}`,
      `DTSTART:${icsTime(booking.startsAt)}`,
      `DTEND:${icsTime(booking.endsAt)}`,
      `SUMMARY:${icsText(`${booking.serviceName} with ${booking.firm.name}`)}`,
      `LOCATION:${icsText(where)}`,
      `DESCRIPTION:${icsText(`With ${booking.lawyer.member.user.name}. Reference ${booking.reference}. Your booking page: ${this.bookingUrl(booking.reference)}`)}`,
      `STATUS:${booking.status === "cancelled" ? "CANCELLED" : "CONFIRMED"}`,
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ].join("\r\n");
  }

  // ── Portal ────────────────────────────────────────────────────────────────────────────────

  /** A lawyer sees their own bookings; the owner and firm admins see the whole firm's. */
  scope(user: FirmUser): Prisma.BookingWhereInput {
    return user.role === "lawyer"
      ? { firmId: user.firmId, lawyerId: user.lawyerId ?? NO_ONE }
      : { firmId: user.firmId };
  }

  async list(user: FirmUser, query: BookingQuery): Promise<Page<BookingRowDto>> {
    const where: Prisma.BookingWhereInput = {
      ...this.scope(user),
      ...(query.lawyerId && user.role !== "lawyer" ? { lawyerId: query.lawyerId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.source ? { source: query.source } : {}),
      ...(query.from || query.to
        ? {
            startsAt: {
              ...(query.from ? { gte: fromLondon(query.from) } : {}),
              ...(query.to ? { lt: fromLondon(addDays(query.to, 1)) } : {}),
            },
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.db.booking.findMany({
        where,
        include: rowInclude,
        orderBy: { startsAt: "desc" },
        skip: (query.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.db.booking.count({ where }),
    ]);
    return { items: items.map(toRow), total, page: query.page, pageSize: PAGE_SIZE };
  }

  /** Bookings that hold or held time in a stretch of UK days, for the day and week views. */
  async calendar(user: FirmUser, query: BookingCalendarQuery): Promise<BookingRowDto[]> {
    const first = query.from ?? toLondon(new Date()).date;
    const bookings = await this.db.booking.findMany({
      where: {
        ...this.scope(user),
        ...(query.lawyerId && user.role !== "lawyer" ? { lawyerId: query.lawyerId } : {}),
        status: { notIn: ["cancelled", "declined", "expired"] },
        startsAt: { gte: fromLondon(first), lt: fromLondon(addDays(first, query.days)) },
      },
      include: rowInclude,
      orderBy: { startsAt: "asc" },
    });
    return bookings.map(toRow);
  }

  async detail(user: FirmUser, id: string): Promise<BookingDetailDto> {
    const booking = await this.db.booking.findFirst({
      where: { ...this.scope(user), id },
      include: detailInclude,
    });
    if (!booking) throw new NotFoundException("Booking not found");
    return toDetail(booking);
  }

  async myDay(user: FirmUser): Promise<MyDayDto> {
    const date = toLondon(new Date()).date;
    const bookings = await this.db.booking.findMany({
      where: {
        ...this.scope(user),
        status: { in: ["confirmed", "in_progress", "completed"] },
        startsAt: { gte: fromLondon(date), lt: fromLondon(addDays(date, 1)) },
      },
      include: rowInclude,
      orderBy: { startsAt: "asc" },
    });
    return {
      date,
      bookings: bookings.map((booking) => ({
        ...toRow(booking),
        clientPhone: booking.clientPhone,
        officeAddress: booking.officeAddress,
        mapUrl: mapUrl(booking.officeAddress),
      })),
    };
  }

  /** The firm's own link and the widget code. Bookings through them are `firm_link`. */
  async bookingLink(user: FirmUser): Promise<BookingLinkDto> {
    const firm = await this.db.firm.findUniqueOrThrow({
      where: { id: user.firmId },
      select: { slug: true },
    });
    const url = this.notifications.link(`/f/${firm.slug}/book`);
    return {
      url,
      widget: `<script src="${this.notifications.link("/widget.js")}" data-firm="${firm.slug}" async></script>`,
    };
  }
}
