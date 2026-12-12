import { ConflictException, Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import {
  type AppealDecisionInput,
  type AppealInput,
  type AppealQuery,
  type AppealRowDto,
  type AppealSummaryDto,
  type BookingDetailDto,
  FEE_APPEAL_DAYS,
  type Page,
} from "@gal/shared";
import { BookingsService } from "../bookings/bookings.service.js";
import { pounds } from "../bookings/text.js";
import { AuditService } from "../common/audit.service.js";
import type { AuthUser, FirmUser } from "../common/decorators.js";
import { APP_CONFIG, type AppConfig } from "../config.js";
import type { FeeAppeal, Prisma } from "../generated/prisma/client.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { canAppeal } from "../rules/billing.js";
import { StripeService } from "../stripe/stripe.service.js";
import { InvoicesService } from "./invoices.service.js";
import { assertNotLinked } from "../common/conflicts.js";

const PAGE_SIZE = 20;

export const toAppeal = (appeal: FeeAppeal | null): AppealSummaryDto | null =>
  appeal
    ? {
        status: appeal.status,
        note: appeal.note,
        at: appeal.createdAt.toISOString(),
        reason: appeal.reason,
        decidedAt: appeal.decidedAt?.toISOString() ?? null,
      }
    : null;

/**
 * "Already my client" (PRD 5.8.8): the firm says a marketplace booking came from someone it
 * already acts for, and a platform admin decides. Accepted = the fee is dropped: the part
 * taken from the client's payment goes back to the firm, the invoiced part is credited.
 */
@Injectable()
export class AppealsService {
  private readonly logger = new Logger("Appeals");

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(BookingsService) private readonly bookings: BookingsService,
    @Inject(InvoicesService) private readonly invoices: InvoicesService,
    @Inject(StripeService) private readonly stripe: StripeService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async create(user: FirmUser, bookingId: string, input: AppealInput): Promise<BookingDetailDto> {
    const booking = await this.db.booking.findFirst({
      where: { id: bookingId, firmId: user.firmId },
      include: { feeAppeal: { select: { id: true } }, firm: { select: { name: true } } },
    });
    if (!booking) throw new NotFoundException("Booking not found");
    if (booking.feeAppeal) throw new ConflictException("You have already asked about this fee.");
    const open = canAppeal({
      feeType: booking.feeType,
      feeStatus: booking.feeStatus,
      bookedAt: booking.createdAt,
      hasAppeal: false,
      now: new Date(),
    });
    if (!open) {
      throw new ConflictException(
        booking.feeType === "new_client" && booking.feeStatus !== "void"
          ? `You can ask within ${FEE_APPEAL_DAYS} days of the booking. That time has passed.`
          : "There is no new-client fee on this booking.",
      );
    }
    try {
      await this.db.$transaction(async (tx) => {
        await tx.feeAppeal.create({
          data: { bookingId, firmId: user.firmId, note: input.note, createdById: user.id },
        });
        await tx.bookingEvent.create({
          data: {
            bookingId,
            firmId: user.firmId,
            type: "fee_appeal",
            note: "The firm said this person was already its client.",
          },
        });
      });
    } catch (error) {
      if ((error as { code?: string }).code === "P2002") {
        throw new ConflictException("You have already asked about this fee.");
      }
      throw error;
    }
    await this.notifications.emailAll(await this.notifications.platformAdmins(), {
      subject: `Fee appeal: ${booking.firm.name}, ${booking.reference}`,
      text: [
        `${booking.firm.name} says the client on ${booking.reference} was already theirs.`,
        `Decide it here: ${this.config.publicUrl}/admin/appeals`,
      ].join("\n"),
    });
    return this.bookings.detail(user, bookingId);
  }

  private include = {
    firm: { select: { id: true, name: true } },
    booking: true,
  } satisfies Prisma.FeeAppealInclude;

  private async toRow(
    appeal: Prisma.FeeAppealGetPayload<{ include: AppealsService["include"] }>,
  ): Promise<AppealRowDto> {
    const { booking } = appeal;
    // Any other booking counts as a clue, cancelled ones too: the admin judges.
    const others = await this.db.booking.findMany({
      where: {
        firmId: appeal.firmId,
        id: { not: booking.id },
        OR: [{ clientEmail: booking.clientEmail }, { clientPhone: booking.clientPhone }],
      },
      select: {
        reference: true,
        status: true,
        source: true,
        startsAt: true,
        clientEmail: true,
        clientPhone: true,
      },
      orderBy: { startsAt: "asc" },
      take: 20,
    });
    return {
      ...(toAppeal(appeal) as AppealSummaryDto),
      id: appeal.id,
      firm: appeal.firm,
      booking: {
        id: booking.id,
        reference: booking.reference,
        source: booking.source,
        status: booking.status,
        startsAt: booking.startsAt.toISOString(),
        bookedAt: booking.createdAt.toISOString(),
        clientName: booking.clientName,
        clientEmail: booking.clientEmail,
        clientPhone: booking.clientPhone,
        serviceName: booking.serviceName,
        feePence: booking.feePence,
        feeStatus: booking.feeStatus,
      },
      matches: others.map((other) => ({
        reference: other.reference,
        status: other.status,
        source: other.source,
        startsAt: other.startsAt.toISOString(),
        sameEmail: other.clientEmail === booking.clientEmail,
        samePhone: other.clientPhone === booking.clientPhone,
      })),
    };
  }

  async list(query: AppealQuery): Promise<Page<AppealRowDto>> {
    const where: Prisma.FeeAppealWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.q
        ? {
            OR: [
              { firm: { name: { contains: query.q, mode: "insensitive" } } },
              { booking: { reference: { contains: query.q, mode: "insensitive" } } },
            ],
          }
        : {}),
    };
    const [appeals, total] = await Promise.all([
      this.db.feeAppeal.findMany({
        where,
        include: this.include,
        orderBy: { createdAt: "desc" },
        skip: (query.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.db.feeAppeal.count({ where }),
    ]);
    const items: AppealRowDto[] = [];
    for (const appeal of appeals) items.push(await this.toRow(appeal));
    return { items, total, page: query.page, pageSize: PAGE_SIZE };
  }

  async decide(admin: AuthUser, id: string, input: AppealDecisionInput): Promise<AppealRowDto> {
    const appeal = await this.db.feeAppeal.findUnique({
      where: { id },
      include: { booking: { include: { payment: true } } },
    });
    if (!appeal) throw new NotFoundException("Appeal not found");
    assertNotLinked(admin, appeal.firmId);
    const { booking } = appeal;
    const payment = booking.payment;
    const feeBackPence =
      input.accept && payment
        ? Math.max(0, payment.applicationFeePence - payment.feeReversedPence)
        : 0;

    const invoiceId = await this.db.$transaction(async (tx) => {
      // Only a waiting appeal is decided: two clicks cannot return the fee twice.
      const claimed = await tx.feeAppeal.updateMany({
        where: { id, status: "pending" },
        data: {
          status: input.accept ? "accepted" : "rejected",
          reason: input.reason,
          decidedById: admin.id,
          decidedAt: new Date(),
        },
      });
      if (claimed.count === 0) throw new ConflictException("This appeal has been decided.");
      let changed: string | null = null;
      if (input.accept) {
        // No fee type left: nothing later (an outcome, a refund) can make the fee owed again.
        await tx.booking.update({
          where: { id: booking.id },
          data: { feeType: "none", feeStatus: "void", isNewClient: false },
        });
        if (payment && feeBackPence > 0) {
          await tx.payment.update({
            where: { id: payment.id },
            data: { feeReversedPence: { increment: feeBackPence } },
          });
        }
        changed = await this.invoices.credit(tx, booking, "already the firm's client");
      }
      await tx.bookingEvent.create({
        data: {
          bookingId: booking.id,
          firmId: appeal.firmId,
          type: input.accept ? "fee_appeal_accepted" : "fee_appeal_rejected",
          note: input.accept
            ? `Fee of ${pounds(booking.feePence)} dropped. ${input.reason}`
            : input.reason,
        },
      });
      await this.audit.log(
        {
          actor: admin,
          action: input.accept ? "appeal.accept" : "appeal.reject",
          entity: "FeeAppeal",
          entityId: id,
          firmId: appeal.firmId,
          before: { feeStatus: booking.feeStatus, feePence: booking.feePence },
          after: input.accept
            ? { feeStatus: "void", feeBackPence }
            : { feeStatus: booking.feeStatus },
        },
        tx,
      );
      return changed;
    });

    if (invoiceId) await this.invoices.refreshPdf(invoiceId);
    if (payment && feeBackPence > 0) {
      try {
        await this.stripe.returnFee(payment.stripePaymentIntentId);
      } catch (error) {
        this.logger.error(`Fee not returned for booking ${booking.id}: ${String(error)}`);
        await this.db.bookingEvent.create({
          data: {
            bookingId: booking.id,
            firmId: appeal.firmId,
            type: "fee_return_failed",
            note: `Stripe did not return ${pounds(feeBackPence)} to the firm. Check it in Stripe.`,
          },
        });
      }
    }
    await this.notifications.emailAll(await this.notifications.firmManagers(appeal.firmId), {
      firmId: appeal.firmId,
      subject: input.accept
        ? `Fee dropped on ${booking.reference}`
        : `Your fee appeal on ${booking.reference} was not accepted`,
      text: [
        input.accept
          ? `We agree this person was already your client. The fee of ${pounds(booking.feePence)} on ${booking.reference} is dropped.`
          : `We looked at ${booking.reference} and the new-client fee stays.`,
        `Our note: ${input.reason}`,
        "",
        "Get A Lawyer",
      ].join("\n"),
    });
    return this.toRow(
      await this.db.feeAppeal.findUniqueOrThrow({ where: { id }, include: this.include }),
    );
  }
}
