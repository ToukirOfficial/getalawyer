import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import type {
  AdminBookingDetailDto,
  AdminBookingQuery,
  AdminBookingRowDto,
  BookingStatus,
  Page,
  RefundInput,
} from "@gal/shared";
import { detailInclude, rowInclude, toDetail, toRow } from "../bookings/bookings.service.js";
import { ChangesService, move } from "../bookings/changes.service.js";
import { pounds, SIGN_OFF } from "../bookings/text.js";
import { InvoicesService } from "../billing/invoices.service.js";
import { AuditService } from "../common/audit.service.js";
import type { AuthUser } from "../common/decorators.js";
import type { Prisma } from "../generated/prisma/client.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { LIVE_STATUSES } from "../rules/booking-status.js";
import { feeShareOfRefund, feeStatusFor } from "../rules/cancellation.js";
import { assertNotLinked } from "../common/conflicts.js";

const PAGE_SIZE = 50;
const firmName = { firm: { select: { id: true, name: true } } } satisfies Prisma.BookingInclude;

/** Every booking on the platform, and the one place a person gives money back by hand. */
@Injectable()
export class AdminBookingsService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(ChangesService) private readonly changes: ChangesService,
    @Inject(InvoicesService) private readonly invoices: InvoicesService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  async list(q: AdminBookingQuery): Promise<Page<AdminBookingRowDto>> {
    const contains = (value: string) => ({ contains: value, mode: "insensitive" as const });
    const where: Prisma.BookingWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.firmId ? { firmId: q.firmId } : {}),
      ...(q.q
        ? {
            OR: [
              { reference: contains(q.q) },
              { clientName: contains(q.q) },
              { clientEmail: contains(q.q) },
              { firm: { name: contains(q.q) } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.db.booking.findMany({
        where,
        include: { ...rowInclude, ...firmName },
        orderBy: { startsAt: "desc" },
        skip: (q.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.db.booking.count({ where }),
    ]);
    return {
      items: rows.map((row) => ({ ...toRow(row), firm: row.firm })),
      total,
      page: q.page,
      pageSize: PAGE_SIZE,
    };
  }

  async detail(id: string): Promise<AdminBookingDetailDto> {
    const booking = await this.db.booking.findUnique({
      where: { id },
      include: { ...detailInclude, ...firmName },
    });
    if (!booking) throw new NotFoundException("Booking not found");
    return {
      ...toDetail(booking),
      // Cancelling and marking are the firm's to do.
      canCancel: false,
      canMarkOutcome: false,
      firm: booking.firm,
      refundablePence: booking.payment
        ? booking.payment.amountPence - booking.payment.refundedPence
        : 0,
      disputes: booking.disputes.map((dispute) => ({
        id: dispute.id,
        status: dispute.status,
        createdAt: dispute.createdAt.toISOString(),
      })),
    };
  }

  /**
   * A-07: full or part refund with a reason. Our fee goes back in the same share. After a
   * completed appointment or a client no-show the booking becomes `refunded`; a booking that
   * was already cancelled keeps its status.
   */
  async refund(admin: AuthUser, id: string, input: RefundInput): Promise<AdminBookingDetailDto> {
    const booking = await this.db.booking.findUnique({ where: { id }, include: { payment: true } });
    if (!booking) throw new NotFoundException("Booking not found");
    assertNotLinked(admin, booking.firmId);
    const { payment } = booking;
    if (!payment) throw new ConflictException("Nothing was paid on this booking.");
    if ((LIVE_STATUSES as readonly BookingStatus[]).includes(booking.status)) {
      throw new ConflictException(
        "This appointment has not happened yet. If the firm cancels it, the client is refunded in full.",
      );
    }
    const paidPence = payment.amountPence - payment.refundedPence;
    const refundPence = input.amountPence ?? paidPence;
    if (paidPence <= 0) throw new ConflictException("Everything has already been refunded.");
    if (refundPence > paidPence) {
      throw new ConflictException(`The most that can be refunded is ${pounds(paidPence)}.`);
    }
    const feeBackPence = feeShareOfRefund({
      amountPence: payment.amountPence,
      paidPence,
      applicationFeePence: payment.applicationFeePence,
      feeHeldPence: payment.applicationFeePence - payment.feeReversedPence,
      refundPence,
    });
    const status =
      booking.status === "completed" || booking.status === "no_show_client"
        ? move(booking.status, "refund")
        : booking.status;
    const feeStatus = feeStatusFor({
      status,
      feeType: booking.feeType,
      paidPence: paidPence - refundPence,
    });

    let creditedInvoice: string | null = null;
    await this.db.$transaction(async (tx) => {
      // The guard on what is already refunded stops two clicks refunding twice.
      const claimed = await tx.payment.updateMany({
        where: { id: payment.id, refundedPence: payment.refundedPence },
        data: {
          refundedPence: { increment: refundPence },
          feeReversedPence: { increment: feeBackPence },
          status: refundPence >= paidPence ? "refunded" : "partly_refunded",
        },
      });
      if (claimed.count === 0) {
        throw new ConflictException("This payment has just been changed. Please look again.");
      }
      await tx.booking.update({ where: { id }, data: { status, feeStatus } });
      // A fee already on an invoice that is no longer owed comes back as a credit.
      if (feeStatus === "void") {
        creditedInvoice = await this.invoices.credit(tx, booking, "refunded to the client");
      }
      await tx.refund.create({
        data: {
          bookingId: id,
          firmId: booking.firmId,
          amountPence: refundPence,
          feeReversedPence: feeBackPence,
          reason: input.reason,
          byUserId: admin.id,
        },
      });
      await tx.bookingEvent.create({
        data: {
          bookingId: id,
          firmId: booking.firmId,
          type: "refunded",
          note: `${pounds(refundPence)} refunded by Get A Lawyer. Reason: ${input.reason}`,
        },
      });
      await this.audit.log(
        {
          actor: admin,
          action: "booking.refund",
          entity: "Booking",
          entityId: id,
          firmId: booking.firmId,
          before: { status: booking.status, refundedPence: payment.refundedPence },
          after: {
            status,
            refundedPence: payment.refundedPence + refundPence,
            feeReversedPence: payment.feeReversedPence + feeBackPence,
          },
        },
        tx,
      );
    });

    if (creditedInvoice) await this.invoices.refreshPdf(creditedInvoice);
    await this.changes.moveMoney(booking, payment.stripePaymentIntentId, {
      refundPence,
      everything: refundPence >= paidPence,
      feeOnly: false,
    });
    await this.notifications.email({
      to: booking.clientEmail,
      firmId: booking.firmId,
      subject: `Your refund of ${pounds(refundPence)} (${booking.reference})`,
      text: [
        `Hi ${booking.clientName},`,
        "",
        `We have refunded ${pounds(refundPence)} to your card. It usually arrives within 5 to 10 working days.`,
        "",
        ...SIGN_OFF,
      ].join("\n"),
    });
    const managers = await this.notifications.firmManagers(booking.firmId);
    await this.notifications.emailAll(
      await this.notifications.wantEmail(managers, "booking_money"),
      {
        firmId: booking.firmId,
        subject: `Refund made on booking ${booking.reference}`,
        text: [
          `Get A Lawyer refunded ${pounds(refundPence)} to ${booking.clientName}. The money comes out of your payout.`,
          `Reason: ${input.reason}`,
          "",
          `Open the booking: ${this.notifications.link(`/portal/bookings/${id}`)}`,
        ].join("\n"),
      },
    );
    return this.detail(id);
  }
}
