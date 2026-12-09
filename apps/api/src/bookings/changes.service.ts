import { randomInt } from "node:crypto";
import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
} from "@nestjs/common";
import type {
  BookingDetailDto,
  BookingSlotsQuery,
  BookingStatus,
  BookingTokenDto,
  ClientBookingDto,
  Outcome,
  ReportInput,
  ReviewInput,
  SlotDto,
} from "@gal/shared";
import { DISPUTE_ACK_HOURS } from "@gal/shared";
import { AvailabilityService } from "../availability/availability.service.js";
import type { FirmUser } from "../common/decorators.js";
import type { Prisma } from "../generated/prisma/client.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { QueueService } from "../queue/queue.service.js";
import { type BookingMove, IllegalMoveError, nextStatus } from "../rules/booking-status.js";
import { decideCancel, feeStatusFor, freeUntil } from "../rules/cancellation.js";
import { addDays, fromLondon, toLondon } from "../rules/london-time.js";
import { SettingsService } from "../settings/settings.service.js";
import { StripeService } from "../stripe/stripe.service.js";
import { hashToken } from "./booking-link.js";
import { BookingsService, isOverlap, SLOT_TAKEN } from "./bookings.service.js";
import { pounds, SIGN_OFF, when } from "./text.js";

const HOUR = 3_600_000;
const REFERENCE_LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const WHO = { client: "the client", firm: "the firm", admin: "Get A Lawyer" } as const;

/** The one place a status move is checked. A move PRD 6 does not allow is a 409, not a crash. */
export function move(status: BookingStatus, step: BookingMove): BookingStatus {
  try {
    return nextStatus(status, step);
  } catch (error) {
    if (error instanceof IllegalMoveError) {
      throw new ConflictException("This booking can no longer be changed that way.");
    }
    throw error;
  }
}

/**
 * Everything that changes a booking after it is made: cancel, move, outcome, reminders,
 * review and "report a problem" (PRD 5.5 to 5.9).
 */
@Injectable()
export class ChangesService implements OnModuleInit {
  private readonly logger = new Logger("BookingChanges");

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(BookingsService) private readonly bookings: BookingsService,
    @Inject(AvailabilityService) private readonly availability: AvailabilityService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(StripeService) private readonly stripe: StripeService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(QueueService) private readonly queue: QueueService,
  ) {}

  onModuleInit(): void {
    this.queue.register("bookings.reminders", async () => {
      await this.sendReminders();
    });
    this.queue.register("bookings.outcomes", async () => {
      await this.markOverdueAttended();
    });
    this.queue.every("bookings.reminders", 5);
    this.queue.every("bookings.outcomes", 30);
  }

  private bookingUrl(reference: string): string {
    return this.notifications.link(`/booking/${this.bookings.linkToken(reference)}`);
  }

  // ── Cancel ────────────────────────────────────────────────────────────────────────────────

  async clientCancel(token: string): Promise<ClientBookingDto> {
    const booking = await this.bookings.byToken(token);
    if (booking.startsAt <= new Date()) {
      throw new ConflictException("This appointment has already started.");
    }
    await this.cancel(booking.id, "client", null);
    return this.bookings.clientBooking(token);
  }

  async firmCancel(user: FirmUser, id: string, reason: string): Promise<BookingDetailDto> {
    const booking = await this.db.booking.findFirst({
      where: { ...this.bookings.scope(user), id },
      select: { id: true },
    });
    if (!booking) throw new NotFoundException("Booking not found");
    await this.cancel(booking.id, "firm", reason);
    return this.bookings.detail(user, id);
  }

  /**
   * PRD 5.6. The firm cancelling refunds in full; a client gets everything back up to the
   * cut-off and nothing after it. A cancelled booking never carries our fee.
   */
  private async cancel(
    bookingId: string,
    by: "client" | "firm",
    reason: string | null,
    /** The lawyer never joined the video call: same money rules as the firm cancelling. */
    noShow = false,
  ): Promise<void> {
    const booking = await this.db.booking.findUniqueOrThrow({
      where: { id: bookingId },
      include: { payment: true },
    });
    // Talk now starts at once and holds the card instead of charging it: its own rules end it.
    if (booking.type === "instant") {
      throw new ConflictException("A talk-now call cannot be cancelled.");
    }
    const status = move(booking.status, noShow ? "firm_no_show" : "cancel");
    const { payment } = booking;
    const paidPence = payment ? payment.amountPence - payment.refundedPence : 0;
    const decision = decideCancel({
      by,
      now: new Date(),
      startsAt: booking.startsAt,
      cutoffHours: booking.cutoffHours,
      paidPence,
      feeHeldPence: payment ? payment.applicationFeePence - payment.feeReversedPence : 0,
    });
    const refundNote =
      decision.refundPence > 0
        ? `${pounds(decision.refundPence)} refunded`
        : paidPence > 0
          ? "after the cut-off, so no refund"
          : "nothing was paid";

    await this.db.$transaction(async (tx) => {
      const claimed = await tx.booking.updateMany({
        where: { id: bookingId, status: booking.status },
        data: {
          status,
          feeStatus: "void",
          ...(noShow ? {} : { cancelledBy: by, cancelReason: reason }),
        },
      });
      if (claimed.count === 0) {
        throw new ConflictException("This booking has just been changed. Please look again.");
      }
      if (payment && (decision.refundPence > 0 || decision.feeBackPence > 0)) {
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            refundedPence: { increment: decision.refundPence },
            feeReversedPence: { increment: decision.feeBackPence },
            ...(decision.refundPence > 0
              ? { status: decision.refundPence >= paidPence ? "refunded" : "partly_refunded" }
              : {}),
          },
        });
      }
      if (decision.refundPence > 0) {
        await tx.refund.create({
          data: {
            bookingId,
            firmId: booking.firmId,
            amountPence: decision.refundPence,
            feeReversedPence: decision.feeBackPence,
            reason: noShow
              ? "The lawyer did not join the video call"
              : by === "firm"
                ? "The firm cancelled"
                : "The client cancelled in time",
          },
        });
      }
      await tx.bookingEvent.create({
        data: {
          bookingId,
          firmId: booking.firmId,
          type: noShow ? "firm_no_show" : "cancelled",
          note: noShow
            ? `The lawyer did not join the video call: ${refundNote}`
            : `Cancelled by ${WHO[by]}: ${refundNote}${reason ? `. Reason: ${reason}` : ""}`,
        },
      });
    });

    if (payment) {
      await this.moveMoney(booking, payment.stripePaymentIntentId, {
        refundPence: decision.refundPence,
        everything: decision.refundPence >= paidPence,
        feeOnly: decision.refundPence === 0 && decision.feeBackPence > 0,
      });
    }
    await this.tellAboutCancel(bookingId, by, decision.refundPence, paidPence, reason, noShow);
  }

  /** PRD 5.7: the lawyer did not come to a video appointment. Full refund, no fee. */
  async firmNoShow(bookingId: string): Promise<void> {
    await this.cancel(bookingId, "firm", null, true);
  }

  /** PRD 5.7: only the client was missing. A paid booking is not refunded. */
  async clientNoShow(bookingId: string): Promise<void> {
    await this.finish(bookingId, "client_no_show", "The client did not join the video call");
  }

  /** A video call that started has reached its end time. */
  async callEnded(bookingId: string): Promise<void> {
    await this.finish(bookingId, "attended", "The video call reached its end time");
  }

  /**
   * The Stripe side of a refund, after our records are written. If Stripe says no, the
   * timeline says so, so a person can finish it by hand.
   */
  async moveMoney(
    booking: { id: string; firmId: string },
    paymentIntentId: string,
    what: { refundPence: number; everything: boolean; feeOnly: boolean },
  ): Promise<void> {
    try {
      if (what.refundPence > 0) {
        await this.stripe.refundPayment(
          paymentIntentId,
          what.everything ? undefined : what.refundPence,
        );
      } else if (what.feeOnly) {
        await this.stripe.returnFee(paymentIntentId);
      }
    } catch (error) {
      this.logger.error(`Booking ${booking.id}: Stripe refused: ${(error as Error).message}`);
      await this.db.bookingEvent.create({
        data: {
          bookingId: booking.id,
          firmId: booking.firmId,
          type: "refund_failed",
          note: "Stripe did not accept the refund. It needs doing by hand in Stripe.",
        },
      });
    }
  }

  private async tellAboutCancel(
    bookingId: string,
    by: "client" | "firm",
    refundPence: number,
    paidPence: number,
    reason: string | null,
    noShow = false,
  ): Promise<void> {
    const booking = await this.people(bookingId);
    const time = when(booking.startsAt);
    const money =
      refundPence > 0
        ? `We have refunded ${pounds(refundPence)} to your card. It usually arrives within 5 to 10 working days.`
        : paidPence > 0
          ? `The appointment was cancelled after the firm's free cancellation time, so the ${pounds(paidPence)} you paid is not refunded.`
          : "Nothing was paid, so there is nothing to refund.";
    await this.notifications.email({
      to: booking.clientEmail,
      firmId: booking.firmId,
      subject: noShow
        ? `We are sorry: your lawyer did not join (${booking.reference})`
        : `Your appointment with ${booking.firm.name} is cancelled (${booking.reference})`,
      text: [
        `Hi ${booking.clientName},`,
        "",
        noShow
          ? `Your lawyer at ${booking.firm.name} did not join the video call on ${time} (UK time). We are sorry.`
          : by === "firm"
            ? `${booking.firm.name} has had to cancel your appointment on ${time} (UK time).`
            : `Your appointment on ${time} (UK time) is cancelled.`,
        ...(by === "firm" && reason ? [`Their message: ${reason}`] : []),
        "",
        money,
        "",
        `Book another time: ${this.notifications.link(`/firms/${booking.firm.slug}`)}`,
        `Your booking page: ${this.bookingUrl(booking.reference)}`,
        "",
        ...SIGN_OFF,
      ].join("\n"),
    });
    await this.notifications.sms({
      to: booking.clientPhone,
      firmId: booking.firmId,
      text: noShow
        ? `Get A Lawyer: your lawyer did not join the call on ${time}. ${refundPence > 0 ? "You are refunded in full. " : ""}Details: ${this.bookingUrl(booking.reference)}`
        : `Get A Lawyer: your appointment with ${booking.firm.name} on ${time} is cancelled. Details: ${this.bookingUrl(booking.reference)}`,
    });
    await this.tellFirm(
      booking,
      noShow
        ? `Missed video call: ${booking.serviceName}, ${time}`
        : `Booking cancelled: ${booking.serviceName}, ${time}`,
      [
        noShow
          ? `${booking.lawyer.member.user.name} did not join the video call with ${booking.clientName} on ${time} (UK time), so it counts as a no-show by the firm.`
          : `${booking.clientName}'s appointment with ${booking.lawyer.member.user.name} on ${time} (UK time) was cancelled by ${WHO[by]}.`,
        refundPence > 0
          ? `${pounds(refundPence)} was refunded to the client.`
          : paidPence > 0
            ? "It was after your cut-off, so the client was not refunded."
            : "Nothing had been paid.",
      ],
    );
  }

  private people(bookingId: string) {
    return this.db.booking.findUniqueOrThrow({
      where: { id: bookingId },
      include: {
        firm: { select: { name: true, slug: true, phone: true } },
        lawyer: {
          select: { member: { select: { user: { select: { name: true, email: true } } } } },
        },
      },
    });
  }

  private async tellFirm(
    booking: Awaited<ReturnType<ChangesService["people"]>>,
    subject: string,
    lines: string[],
  ): Promise<void> {
    const managers = await this.notifications.firmManagers(booking.firmId);
    const people = await this.notifications.wantEmail(
      [booking.lawyer.member.user.email, ...managers],
      "booking_change",
    );
    await this.notifications.emailAll(people, {
      firmId: booking.firmId,
      subject,
      text: [
        ...lines,
        "",
        `Reference: ${booking.reference}`,
        `Open the booking: ${this.notifications.link(`/portal/bookings/${booking.id}`)}`,
      ].join("\n"),
    });
  }

  // ── Move to another time ──────────────────────────────────────────────────────────────────

  /** A booking the client may still move, with what the slot rule needs. */
  private async movable(token: string) {
    const booking = await this.bookings.byToken(token);
    move(booking.status, "cancel");
    const now = new Date();
    if (now > freeUntil(booking.startsAt, booking.cutoffHours)) {
      throw new ConflictException(
        "It is too late to move this appointment online. Please call the firm.",
      );
    }
    const [firm, lawyer] = await Promise.all([
      this.db.firm.findUniqueOrThrow({
        where: { id: booking.firmId },
        select: { status: true, bufferMinutes: true, windowDays: true, minNoticeMinutes: true },
      }),
      this.db.lawyerProfile.findUniqueOrThrow({
        where: { id: booking.lawyerId },
        select: { status: true, member: { select: { removedAt: true } } },
      }),
    ]);
    if (firm.status !== "approved" || lawyer.status !== "approved" || lawyer.member.removedAt) {
      throw new ConflictException("This appointment cannot be moved online. Please call the firm.");
    }
    const durationMinutes = Math.round(
      (booking.endsAt.getTime() - booking.startsAt.getTime()) / 60_000,
    );
    return { booking, firm, durationMinutes, now };
  }

  /** Free times for moving the appointment: same lawyer, same length. */
  async slots(token: string, query: BookingSlotsQuery): Promise<SlotDto[]> {
    const { booking, firm, durationMinutes, now } = await this.movable(token);
    const today = toLondon(now).date;
    const first = query.from && query.from > today ? query.from : today;
    const slots = await this.availability.slots({
      firm,
      durationMinutes,
      lawyerIds: [booking.lawyerId],
      from: fromLondon(first),
      to: fromLondon(addDays(first, query.days)),
      now,
      ignoreBookingId: booking.id,
    });
    return slots
      .filter((slot) => slot.start.getTime() !== booking.startsAt.getTime())
      .map((slot) => ({
        start: slot.start.toISOString(),
        end: slot.end.toISOString(),
        lawyerId: slot.lawyerId,
      }));
  }

  /**
   * PRD 5.6: moving = cancel + a new booking in one go, with the same payment. The source and
   * the fee decision carry over, so moving never changes what the firm owes.
   */
  async reschedule(token: string, startIso: string): Promise<BookingTokenDto> {
    const { booking: old, firm, durationMinutes, now } = await this.movable(token);
    const start = new Date(startIso);
    if (start.getTime() === old.startsAt.getTime()) {
      throw new ConflictException("That is the time you already have.");
    }
    const end = new Date(start.getTime() + durationMinutes * 60_000);
    const reference = `GAL-${Array.from({ length: 8 }, () => REFERENCE_LETTERS[randomInt(REFERENCE_LETTERS.length)]).join("")}`;

    let created: { id: string };
    try {
      created = await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${old.lawyerId}))::text AS locked`;
        const day = toLondon(start).date;
        const free = await this.availability.slots({
          firm,
          durationMinutes,
          lawyerIds: [old.lawyerId],
          from: fromLondon(day),
          to: fromLondon(addDays(day, 1)),
          now,
          ignoreBookingId: old.id,
        });
        if (!free.some((slot) => slot.start.getTime() === start.getTime())) {
          throw new ConflictException(SLOT_TAKEN);
        }
        const claimed = await tx.booking.updateMany({
          where: { id: old.id, status: "confirmed" },
          data: { status: "cancelled", cancelledBy: "client", cancelReason: "Moved to a new time" },
        });
        if (claimed.count === 0) {
          throw new ConflictException("This booking has just been changed. Please look again.");
        }
        const copy: Prisma.BookingUncheckedCreateInput = {
          reference,
          firmId: old.firmId,
          lawyerId: old.lawyerId,
          serviceId: old.serviceId,
          type: old.type,
          mode: old.mode,
          status: "confirmed",
          source: old.source,
          startsAt: start,
          endsAt: end,
          serviceName: old.serviceName,
          officeAddress: old.officeAddress,
          clientName: old.clientName,
          clientEmail: old.clientEmail,
          clientPhone: old.clientPhone,
          summary: old.summary,
          tokenHash: hashToken(this.bookings.linkToken(reference)),
          isNewClient: old.isNewClient,
          priceType: old.priceType,
          pricePence: old.pricePence,
          chargedPence: old.chargedPence,
          feeType: old.feeType,
          feePence: old.feePence,
          applicationFeePence: old.applicationFeePence,
          invoiceFeePence: old.invoiceFeePence,
          feeStatus: old.feeStatus,
          cutoffHours: old.cutoffHours,
          rescheduledFromId: old.id,
        };
        const next = await tx.booking.create({ data: copy });
        // The old booking keeps no fee and no money: both now belong to the new one.
        await tx.booking.update({ where: { id: old.id }, data: { feeStatus: "void" } });
        if (old.payment) {
          await tx.payment.update({ where: { id: old.payment.id }, data: { bookingId: next.id } });
        }
        await tx.bookingEvent.createMany({
          data: [
            {
              bookingId: old.id,
              firmId: old.firmId,
              type: "rescheduled",
              note: `Moved by the client to ${when(start)}. New reference ${reference}`,
            },
            {
              bookingId: next.id,
              firmId: old.firmId,
              type: "booked",
              note: `Moved by the client from ${when(old.startsAt)} (${old.reference})${old.payment ? ". The payment came with it" : ""}`,
            },
          ],
        });
        return { id: next.id };
      });
    } catch (error) {
      if (isOverlap(error)) throw new ConflictException(SLOT_TAKEN);
      throw error;
    }
    await this.bookings.announce(created.id, "moved");
    return { token: this.bookings.linkToken(reference) };
  }

  // ── What happened ─────────────────────────────────────────────────────────────────────────

  /** PRD 5.5.7: after the appointment the firm says whether the client came. */
  async markOutcome(user: FirmUser, id: string, outcome: Outcome): Promise<BookingDetailDto> {
    const booking = await this.db.booking.findFirst({
      where: { ...this.bookings.scope(user), id },
      select: { id: true, startsAt: true, mode: true },
    });
    if (!booking) throw new NotFoundException("Booking not found");
    if (booking.mode === "video") {
      throw new ConflictException(
        "A video call is marked by the system, from who joined the room.",
      );
    }
    if (booking.startsAt > new Date()) {
      throw new ConflictException("You can mark this once the appointment has started.");
    }
    await this.finish(booking.id, outcome, "Marked by the firm");
    return this.bookings.detail(user, id);
  }

  private async finish(bookingId: string, outcome: Outcome, note: string): Promise<void> {
    const booking = await this.db.booking.findUniqueOrThrow({
      where: { id: bookingId },
      include: { payment: true },
    });
    // "Attended" is the two moves in_progress → completed made together.
    const status =
      outcome === "attended"
        ? move(
            booking.status === "in_progress" ? booking.status : move(booking.status, "start"),
            "complete",
          )
        : move(booking.status, "client_no_show");
    const paidPence = booking.payment
      ? booking.payment.amountPence - booking.payment.refundedPence
      : 0;
    await this.db.$transaction(async (tx) => {
      const claimed = await tx.booking.updateMany({
        where: { id: bookingId, status: booking.status },
        data: {
          status,
          feeStatus: feeStatusFor({ status, feeType: booking.feeType, paidPence }),
        },
      });
      if (claimed.count === 0) {
        throw new ConflictException("This booking has just been changed. Please look again.");
      }
      await tx.bookingEvent.create({
        data: {
          bookingId,
          firmId: booking.firmId,
          type: outcome === "attended" ? "completed" : "client_no_show",
          note,
        },
      });
    });
    if (status !== "completed") return;
    await this.notifications.email({
      to: booking.clientEmail,
      firmId: booking.firmId,
      subject: "How was your appointment?",
      text: [
        `Hi ${booking.clientName},`,
        "",
        `Thank you for using Get A Lawyer. How was your ${booking.serviceName.toLowerCase()}?`,
        `Leave a short review, or tell us if something went wrong: ${this.bookingUrl(booking.reference)}`,
        "",
        ...SIGN_OFF,
      ].join("\n"),
    });
  }

  /** The firm said nothing for 48 hours (an admin setting): the appointment counts as attended. */
  async markOverdueAttended(now = new Date()): Promise<number> {
    const { outcomeHours } = await this.settings.get();
    const overdue = await this.db.booking.findMany({
      where: {
        status: "confirmed",
        type: "scheduled",
        mode: { not: "video" },
        endsAt: { lt: new Date(now.getTime() - outcomeHours * HOUR) },
      },
      select: { id: true },
      take: 200,
    });
    let done = 0;
    for (const booking of overdue) {
      try {
        await this.finish(
          booking.id,
          "attended",
          `Marked attended automatically: the firm said nothing for ${outcomeHours} hours`,
        );
        done++;
      } catch (error) {
        if (!(error instanceof ConflictException)) throw error;
      }
    }
    return done;
  }

  // ── Reminders ─────────────────────────────────────────────────────────────────────────────

  /**
   * PRD 5.5.4: email and SMS about 24 hours and 1 hour before. Each is sent once. Someone who
   * booked inside the window already has their confirmation, so that reminder is skipped.
   */
  async sendReminders(now = new Date()): Promise<number> {
    let sent = 0;
    for (const reminder of [
      { hours: 24, field: "reminder24SentAt", label: "tomorrow" },
      { hours: 1, field: "reminder1SentAt", label: "in one hour" },
    ] as const) {
      const due = await this.db.booking.findMany({
        where: {
          status: "confirmed",
          type: "scheduled",
          [reminder.field]: null,
          startsAt: { gt: now, lte: new Date(now.getTime() + reminder.hours * HOUR) },
        },
        include: { firm: { select: { name: true, phone: true } } },
        take: 200,
      });
      for (const booking of due) {
        const claimed = await this.db.booking.updateMany({
          where: { id: booking.id, [reminder.field]: null },
          data: { [reminder.field]: now },
        });
        if (claimed.count === 0) continue;
        // Booked less than the reminder time (plus a little) before the start: no reminder.
        const notice = booking.startsAt.getTime() - booking.createdAt.getTime();
        if (notice < reminder.hours * HOUR * 1.25) continue;
        const time = when(booking.startsAt);
        const url = this.bookingUrl(booking.reference);
        const how =
          booking.mode === "video"
            ? "It is a video call. The link to join is on your booking page."
            : booking.mode === "phone"
              ? `It is a phone call. The lawyer will call you on ${booking.clientPhone}.`
              : `It is in person at ${booking.officeAddress ?? "the firm's office"}.`;
        await this.notifications.email({
          to: booking.clientEmail,
          firmId: booking.firmId,
          subject: `Reminder: your appointment with ${booking.firm.name} is ${reminder.label}`,
          text: [
            `Hi ${booking.clientName},`,
            "",
            `Your ${booking.serviceName.toLowerCase()} with ${booking.firm.name} is on ${time} (UK time).`,
            how,
            "",
            `Your booking page: ${url}`,
            `Questions? Call ${booking.firm.name} on ${booking.firm.phone}.`,
            "",
            ...SIGN_OFF,
          ].join("\n"),
        });
        await this.notifications.sms({
          to: booking.clientPhone,
          firmId: booking.firmId,
          text: `Get A Lawyer reminder: your appointment with ${booking.firm.name} is ${reminder.label}, ${time} (UK time). ${url}`,
        });
        await this.db.bookingEvent.create({
          data: {
            bookingId: booking.id,
            firmId: booking.firmId,
            type: "reminder",
            note: `${reminder.hours}-hour reminder sent by email and text`,
          },
        });
        sent++;
      }
    }
    return sent;
  }

  // ── Review and report ─────────────────────────────────────────────────────────────────────

  /** C-25: after a completed appointment only, once. */
  async review(token: string, input: ReviewInput): Promise<ClientBookingDto> {
    const booking = await this.bookings.byToken(token);
    if (booking.status !== "completed") {
      throw new ConflictException("You can leave a review once the appointment has taken place.");
    }
    if (booking.review) throw new ConflictException("You have already reviewed this appointment.");
    try {
      await this.db.$transaction([
        this.db.review.create({
          data: {
            bookingId: booking.id,
            firmId: booking.firmId,
            lawyerId: booking.lawyerId,
            rating: input.rating,
            comment: input.comment || null,
          },
        }),
        this.db.bookingEvent.create({
          data: {
            bookingId: booking.id,
            firmId: booking.firmId,
            type: "reviewed",
            note: `The client left ${input.rating} out of 5`,
          },
        }),
      ]);
    } catch (error) {
      if ((error as { code?: string }).code === "P2002") {
        throw new ConflictException("You have already reviewed this appointment.");
      }
      throw error;
    }
    return this.bookings.clientBooking(token);
  }

  /** C-24: the client's message becomes a dispute for the platform team. */
  async report(token: string, input: ReportInput): Promise<ClientBookingDto> {
    const booking = await this.bookings.byToken(token);
    if (booking.disputes.length > 0) {
      throw new ConflictException(
        "We already have your report for this booking and will be in touch.",
      );
    }
    const dispute = await this.db.$transaction(async (tx) => {
      const made = await tx.dispute.create({
        data: {
          bookingId: booking.id,
          firmId: booking.firmId,
          openedBy: "client",
          message: input.message,
        },
      });
      await tx.bookingEvent.create({
        data: {
          bookingId: booking.id,
          firmId: booking.firmId,
          type: "reported",
          note: "The client reported a problem",
        },
      });
      return made;
    });
    await this.notifications.email({
      to: booking.clientEmail,
      firmId: booking.firmId,
      subject: `We have your report (${booking.reference})`,
      text: [
        `Hi ${booking.clientName},`,
        "",
        `Thank you for telling us. A person at Get A Lawyer will reply within ${DISPUTE_ACK_HOURS} hours.`,
        "",
        "What you told us:",
        input.message,
        "",
        ...SIGN_OFF,
      ].join("\n"),
    });
    await this.notifications.emailAll(await this.notifications.platformAdmins(), {
      firmId: booking.firmId,
      subject: `New dispute: ${booking.reference}, ${booking.firm.name}`,
      text: [
        `${booking.clientName} reported a problem with their booking at ${booking.firm.name}.`,
        `Answer within ${DISPUTE_ACK_HOURS} hours.`,
        "",
        `Open it: ${this.notifications.link(`/admin/disputes/${dispute.id}`)}`,
      ].join("\n"),
    });
    return this.bookings.clientBooking(token);
  }
}
