import { Controller, Get, Inject, Query } from "@nestjs/common";
import {
  type AdminDashboardDto,
  type AuditLogDto,
  type AuditQuery,
  auditQuerySchema,
  type MessageDto,
  type MessageQuery,
  messageQuerySchema,
  type Page,
  PLATFORM_ROLES,
} from "@gal/shared";
import { Roles } from "../common/decorators.js";
import { addDays, fromLondon, toLondon } from "../rules/london-time.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { RechecksService } from "../checks/rechecks.service.js";

const PAGE_SIZE = 50;

/** Read-only lists for platform admin and support. */
@Roles(...PLATFORM_ROLES)
@Controller("admin")
export class AdminController {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(RechecksService) private readonly rechecks: RechecksService,
  ) {}

  @Get("dashboard")
  async dashboard(): Promise<AdminDashboardDto> {
    const submitted = { status: { notIn: ["draft" as const] } };
    const [firms, waitingLawyers, approvedLawyers, documents, messagesToday] = await Promise.all([
      this.db.firm.groupBy({ by: ["status"], _count: true }),
      // The same rule as the verification queue: lawyers of firms not yet sent in do not count.
      this.db.lawyerProfile.count({
        where: { status: "pending", member: { removedAt: null }, firm: submitted },
      }),
      this.db.lawyerProfile.count({
        where: { status: "approved", member: { removedAt: null } },
      }),
      this.db.document.count({
        where: {
          status: "pending",
          OR: [
            { lawyerId: null, firm: { status: "approved" } },
            { lawyer: { status: "approved" } },
          ],
        },
      }),
      this.db.message.count({ where: { createdAt: { gt: new Date(Date.now() - 86_400_000) } } }),
    ]);
    const count = (status: string) => firms.find((row) => row.status === status)?._count ?? 0;
    const now = new Date();
    const today = toLondon(now).date;
    const dayStart = fromLondon(today);
    const dayEnd = fromLondon(addDays(today, 1));
    const monthStart = fromLondon(`${today.slice(0, 8)}01`);
    const notHappening = {
      notIn: ["cancelled", "declined", "expired"] as ("cancelled" | "declined" | "expired")[],
    };
    const [
      calls,
      requests,
      todayAll,
      todayUpcoming,
      disputesOpen,
      disputesOverdue,
      appealsPending,
      payments,
      fees,
      autoFirms,
      autoLawyers,
    ] = await Promise.all([
      this.db.booking.count({ where: { status: "in_progress" } }),
      this.db.booking.count({ where: { status: "requested" } }),
      this.db.booking.count({
        where: { startsAt: { gte: dayStart, lt: dayEnd }, status: notHappening },
      }),
      this.db.booking.count({
        where: { startsAt: { gte: now, lt: dayEnd }, status: "confirmed" },
      }),
      this.db.dispute.count({ where: { status: { not: "resolved" } } }),
      // PRD: a first answer is due within 24 hours.
      this.db.dispute.count({
        where: {
          status: { not: "resolved" },
          acknowledgedAt: null,
          createdAt: { lt: new Date(now.getTime() - 86_400_000) },
        },
      }),
      this.db.feeAppeal.count({ where: { status: "pending" } }),
      this.db.payment.aggregate({
        where: { createdAt: { gte: monthStart } },
        _sum: { amountPence: true, refundedPence: true },
      }),
      this.db.booking.aggregate({
        where: { feeStatus: "earned", endsAt: { gte: monthStart, lt: dayEnd } },
        _sum: { feePence: true },
      }),
      this.db.firm.count({ where: { status: "suspended", autoSuspension: { not: null } } }),
      this.db.lawyerProfile.count({
        where: { status: "suspended", autoSuspension: { not: null }, member: { removedAt: null } },
      }),
    ]);
    return {
      live: { calls, requests },
      today: { bookings: todayAll, upcoming: todayUpcoming },
      disputes: { open: disputesOpen, overdue: disputesOverdue },
      appealsPending,
      month: {
        paymentsPence: (payments._sum.amountPence ?? 0) - (payments._sum.refundedPence ?? 0),
        feesPence: fees._sum.feePence ?? 0,
      },
      autoSuspended: autoFirms + autoLawyers,
      waiting: { firms: count("pending"), lawyers: waitingLawyers, documents },
      firms: {
        approved: count("approved"),
        settingUp: count("draft") + count("rejected"),
        suspended: count("suspended"),
      },
      lawyers: { approved: approvedLawyers },
      messagesToday,
      rechecks: await this.rechecks.counts(),
    };
  }

  @Get("audit")
  async audit(@Query({ schema: auditQuerySchema }) q: AuditQuery): Promise<Page<AuditLogDto>> {
    const where = {
      ...(q.firmId ? { firmId: q.firmId } : {}),
      ...(q.q ? { action: { contains: q.q, mode: "insensitive" as const } } : {}),
    };
    const [rows, total] = await Promise.all([
      this.db.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (q.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.db.auditLog.count({ where }),
    ]);
    const ids = <T extends string | null>(values: T[]) => [
      ...new Set(values.filter((v): v is NonNullable<T> => v !== null)),
    ];
    const [actors, firms] = await Promise.all([
      this.db.user.findMany({
        where: { id: { in: ids(rows.map((r) => r.actorId)) } },
        select: { id: true, name: true },
      }),
      this.db.firm.findMany({
        where: { id: { in: ids(rows.map((r) => r.firmId)) } },
        select: { id: true, name: true },
      }),
    ]);
    const actorName = new Map(actors.map((a) => [a.id, a.name]));
    const firmName = new Map(firms.map((f) => [f.id, f.name]));
    return {
      items: rows.map((r) => ({
        id: r.id,
        at: r.createdAt.toISOString(),
        actor: r.actorId ? `${actorName.get(r.actorId) ?? "Unknown"} (${r.actorRole})` : "System",
        action: r.action,
        entity: r.entity,
        entityId: r.entityId,
        firm: r.firmId ? (firmName.get(r.firmId) ?? null) : null,
        before: r.before,
        after: r.after,
      })),
      total,
      page: q.page,
      pageSize: PAGE_SIZE,
    };
  }

  /** Every email and SMS, logged or sent (PRD 8). */
  @Get("messages")
  async messages(
    @Query({ schema: messageQuerySchema }) q: MessageQuery,
  ): Promise<Page<MessageDto>> {
    const where = {
      ...(q.channel ? { channel: q.channel } : {}),
      ...(q.q ? { to: { contains: q.q, mode: "insensitive" as const } } : {}),
    };
    const [rows, total] = await Promise.all([
      this.db.message.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (q.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.db.message.count({ where }),
    ]);
    return {
      items: rows.map((r) => ({
        id: r.id,
        at: r.createdAt.toISOString(),
        channel: r.channel,
        to: r.to,
        subject: r.subject,
        body: r.body,
        status: r.status,
      })),
      total,
      page: q.page,
      pageSize: PAGE_SIZE,
    };
  }
}
