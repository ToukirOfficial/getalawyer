import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  DISPUTE_ACK_HOURS,
  DISPUTE_RESOLVE_WORKING_DAYS,
  type DisputeCreateInput,
  type DisputeDetailDto,
  type DisputeQuery,
  type DisputeRowDto,
  type DisputeUpdateInput,
  type Page,
} from "@gal/shared";
import { AuditService } from "../common/audit.service.js";
import type { AuthUser } from "../common/decorators.js";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { addWorkingDays } from "../rules/cancellation.js";
import { assertNotLinked } from "../common/conflicts.js";

const PAGE_SIZE = 50;
const include = {
  booking: {
    select: {
      id: true,
      reference: true,
      clientName: true,
      clientEmail: true,
      clientPhone: true,
      serviceName: true,
      firm: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.DisputeInclude;
type Row = Prisma.DisputeGetPayload<{ include: typeof include }>;

const toRow = (dispute: Row): DisputeRowDto => ({
  id: dispute.id,
  status: dispute.status,
  openedBy: dispute.openedBy,
  message: dispute.message,
  createdAt: dispute.createdAt.toISOString(),
  acknowledgedAt: dispute.acknowledgedAt?.toISOString() ?? null,
  resolvedAt: dispute.resolvedAt?.toISOString() ?? null,
  acknowledgeBy: new Date(
    dispute.createdAt.getTime() + DISPUTE_ACK_HOURS * 3_600_000,
  ).toISOString(),
  resolveBy: addWorkingDays(dispute.createdAt, DISPUTE_RESOLVE_WORKING_DAYS).toISOString(),
  booking: {
    id: dispute.booking.id,
    reference: dispute.booking.reference,
    clientName: dispute.booking.clientName,
    serviceName: dispute.booking.serviceName,
  },
  firm: dispute.booking.firm,
});

/** A-08: problems with bookings, worked by platform admin and support (PRD 5.9). */
@Injectable()
export class DisputesService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(q: DisputeQuery): Promise<Page<DisputeRowDto>> {
    const contains = (value: string) => ({ contains: value, mode: "insensitive" as const });
    const where: Prisma.DisputeWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.q
        ? {
            booking: {
              OR: [
                { reference: contains(q.q) },
                { clientName: contains(q.q) },
                { firm: { name: contains(q.q) } },
              ],
            },
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.db.dispute.findMany({
        where,
        include,
        // Unresolved first, oldest first: the one closest to its deadline is on top.
        orderBy: [{ resolvedAt: { sort: "desc", nulls: "first" } }, { createdAt: "asc" }],
        skip: (q.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.db.dispute.count({ where }),
    ]);
    return { items: rows.map(toRow), total, page: q.page, pageSize: PAGE_SIZE };
  }

  async detail(id: string): Promise<DisputeDetailDto> {
    const dispute = await this.db.dispute.findUnique({
      where: { id },
      include: {
        ...include,
        notes: {
          orderBy: { createdAt: "asc" },
          include: { author: { select: { name: true } } },
        },
      },
    });
    if (!dispute) throw new NotFoundException("Dispute not found");
    return {
      ...toRow(dispute),
      resolution: dispute.resolution,
      client: { email: dispute.booking.clientEmail, phone: dispute.booking.clientPhone },
      notes: dispute.notes.map((note) => ({
        id: note.id,
        at: note.createdAt.toISOString(),
        author: note.author.name,
        body: note.body,
      })),
    };
  }

  /** The team opens one itself, for example after a phone call from the client or the firm. */
  async create(admin: AuthUser, input: DisputeCreateInput): Promise<DisputeDetailDto> {
    const booking = await this.db.booking.findUnique({
      where: { id: input.bookingId },
      select: { id: true, firmId: true },
    });
    if (!booking) throw new NotFoundException("Booking not found");
    assertNotLinked(admin, booking.firmId);
    const open = await this.db.dispute.count({
      where: { bookingId: booking.id, status: { not: "resolved" } },
    });
    if (open > 0) throw new ConflictException("This booking already has an open dispute.");
    const dispute = await this.db.$transaction(async (tx) => {
      const made = await tx.dispute.create({
        data: {
          bookingId: booking.id,
          firmId: booking.firmId,
          openedBy: "admin",
          message: input.message,
          // The team opened it, so it has been seen.
          acknowledgedAt: new Date(),
        },
      });
      await tx.bookingEvent.create({
        data: {
          bookingId: booking.id,
          firmId: booking.firmId,
          type: "reported",
          note: "Get A Lawyer opened a dispute",
        },
      });
      await this.audit.log(
        {
          actor: admin,
          action: "dispute.open",
          entity: "Dispute",
          entityId: made.id,
          firmId: booking.firmId,
        },
        tx,
      );
      return made;
    });
    return this.detail(dispute.id);
  }

  async update(admin: AuthUser, id: string, input: DisputeUpdateInput): Promise<DisputeDetailDto> {
    const dispute = await this.db.dispute.findUnique({ where: { id } });
    if (!dispute) throw new NotFoundException("Dispute not found");
    assertNotLinked(admin, dispute.firmId);
    const resolved = input.status === "resolved";
    await this.db.$transaction(async (tx) => {
      await tx.dispute.update({
        where: { id },
        data: {
          status: input.status,
          acknowledgedAt: dispute.acknowledgedAt ?? new Date(),
          resolvedAt: resolved ? (dispute.resolvedAt ?? new Date()) : null,
          resolution: resolved ? input.resolution : null,
        },
      });
      if (resolved && dispute.status !== "resolved") {
        await tx.bookingEvent.create({
          data: {
            bookingId: dispute.bookingId,
            firmId: dispute.firmId,
            type: "dispute_resolved",
            note: "Get A Lawyer resolved the dispute",
          },
        });
      }
      await this.audit.log(
        {
          actor: admin,
          action: "dispute.status",
          entity: "Dispute",
          entityId: id,
          firmId: dispute.firmId,
          before: { status: dispute.status },
          after: { status: input.status },
        },
        tx,
      );
    });
    return this.detail(id);
  }

  /** The first note counts as the answer the 24-hour timer waits for. */
  async addNote(admin: AuthUser, id: string, body: string): Promise<DisputeDetailDto> {
    const dispute = await this.db.dispute.findUnique({ where: { id } });
    if (!dispute) throw new NotFoundException("Dispute not found");
    assertNotLinked(admin, dispute.firmId);
    await this.db.$transaction([
      this.db.disputeNote.create({ data: { disputeId: id, authorId: admin.id, body } }),
      this.db.dispute.update({
        where: { id },
        data: { acknowledgedAt: dispute.acknowledgedAt ?? new Date() },
      }),
    ]);
    return this.detail(id);
  }
}
