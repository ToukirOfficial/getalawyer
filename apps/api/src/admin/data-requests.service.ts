import { createHash } from "node:crypto";
import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { DataRequestPreviewDto, DataRequestRowDto } from "@gal/shared";
import { AuditService } from "../common/audit.service.js";
import type { AuthUser } from "../common/decorators.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { LIVE_STATUSES } from "../rules/booking-status.js";

const REMOVED = "Removed at the client's request";

/** "jane@example.com" → "j•••@example.com". Enough to tell requests apart, not to read. */
export const maskEmail = (email: string): string => {
  const [name = "", domain = ""] = email.split("@");
  return `${name.slice(0, 1)}•••@${domain}`;
};

const hashEmail = (email: string): string => createHash("sha256").update(email).digest("hex");

/**
 * A-15, PRD 5.12: a client asks for a copy of their data, or for it to be deleted. Clients
 * have no account, so the request is found by the email address on their bookings.
 */
@Injectable()
export class DataRequestsService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(): Promise<DataRequestRowDto[]> {
    const rows = await this.db.dataRequest.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
    const staff = await this.db.user.findMany({
      where: { id: { in: [...new Set(rows.map((row) => row.handledById))] } },
      select: { id: true, name: true },
    });
    const names = new Map(staff.map((person) => [person.id, person.name]));
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      emailMasked: row.emailMasked,
      bookings: row.bookings,
      handledBy: names.get(row.handledById) ?? "Unknown",
      at: row.createdAt.toISOString(),
    }));
  }

  private async found(email: string) {
    const bookings = await this.db.booking.findMany({
      where: { clientEmail: email },
      select: {
        id: true,
        clientPhone: true,
        status: true,
        endsAt: true,
        firm: { select: { name: true } },
      },
    });
    const phones = [...new Set(bookings.map((b) => b.clientPhone).filter(Boolean))];
    const messages = await this.db.message.count({
      where: { OR: [{ to: email }, ...(phones.length ? [{ to: { in: phones } }] : [])] },
    });
    const consents = await this.db.consent.count({ where: { email } });
    return { bookings, phones, messages, consents };
  }

  async preview(email: string): Promise<DataRequestPreviewDto> {
    const { bookings, messages, consents } = await this.found(email);
    if (bookings.length === 0 && messages === 0 && consents === 0) {
      throw new NotFoundException("We hold nothing for this email address");
    }
    const now = new Date();
    return {
      emailMasked: maskEmail(email),
      bookings: bookings.length,
      upcoming: bookings.filter(
        (b) => (LIVE_STATUSES as readonly string[]).includes(b.status) && b.endsAt > now,
      ).length,
      firms: [...new Set(bookings.map((b) => b.firm.name))].sort(),
      messages,
    };
  }

  /** Everything held about the client, as one JSON document for the admin to send on. */
  async export(actor: AuthUser, email: string): Promise<Record<string, unknown>> {
    const { bookings: found, phones } = await this.found(email);
    const ids = found.map((b) => b.id);
    const [bookings, consents, messages] = await Promise.all([
      this.db.booking.findMany({
        where: { id: { in: ids } },
        orderBy: { startsAt: "asc" },
        select: {
          reference: true,
          serviceName: true,
          startsAt: true,
          endsAt: true,
          status: true,
          mode: true,
          clientName: true,
          clientEmail: true,
          clientPhone: true,
          summary: true,
          chargedPence: true,
          createdAt: true,
          firm: { select: { name: true } },
          lawyer: { select: { member: { select: { user: { select: { name: true } } } } } },
          refunds: { select: { amountPence: true, createdAt: true } },
          review: { select: { rating: true, comment: true, createdAt: true } },
          disputes: { select: { message: true, status: true, createdAt: true } },
        },
      }),
      this.db.consent.findMany({
        where: { email },
        select: { documentKey: true, version: true, ip: true, createdAt: true },
      }),
      this.db.message.findMany({
        where: { OR: [{ to: email }, ...(phones.length ? [{ to: { in: phones } }] : [])] },
        orderBy: { createdAt: "asc" },
        select: { channel: true, to: true, subject: true, body: true, createdAt: true },
      }),
    ]);
    if (bookings.length === 0 && consents.length === 0 && messages.length === 0) {
      throw new NotFoundException("We hold nothing for this email address");
    }
    await this.record(actor, "export", email, bookings.length);
    return {
      exportedAt: new Date().toISOString(),
      email,
      note: "Get A Lawyer is a marketplace. Each firm is the data controller for its own client records.",
      bookings: bookings.map(({ firm, lawyer, ...b }) => ({
        ...b,
        firm: firm.name,
        lawyer: lawyer.member.user.name,
      })),
      consents,
      messages,
    };
  }

  /**
   * Blanks the client's details everywhere they appear. Payment, fee and refund amounts stay,
   * as the firms' and our accounts need them. Refused while a booking is still to come.
   */
  async remove(actor: AuthUser, email: string): Promise<DataRequestPreviewDto> {
    const preview = await this.preview(email);
    if (preview.upcoming > 0) {
      throw new ConflictException(
        `This client has ${preview.upcoming} booking${preview.upcoming === 1 ? "" : "s"} still to come. Delete the data once ${preview.upcoming === 1 ? "it is" : "they are"} over or cancelled.`,
      );
    }
    const { bookings, phones } = await this.found(email);
    const ids = bookings.map((b) => b.id);
    await this.db.$transaction(async (tx) => {
      await tx.booking.updateMany({
        where: { id: { in: ids } },
        data: { clientName: REMOVED, clientEmail: "", clientPhone: "", summary: null },
      });
      await tx.checkout.updateMany({
        where: { clientEmail: email },
        data: { clientName: REMOVED, clientEmail: "", clientPhone: "", summary: null, ip: "" },
      });
      await tx.review.updateMany({ where: { bookingId: { in: ids } }, data: { comment: null } });
      await tx.dispute.updateMany({
        where: { bookingId: { in: ids } },
        data: { message: REMOVED },
      });
      await tx.consent.updateMany({ where: { email }, data: { email: null, ip: "" } });
      await tx.message.deleteMany({
        where: { OR: [{ to: email }, ...(phones.length ? [{ to: { in: phones } }] : [])] },
      });
      await this.record(actor, "delete", email, ids.length, tx);
    });
    return { ...preview, bookings: 0, messages: 0, firms: [] };
  }

  private async record(
    actor: AuthUser,
    kind: "export" | "delete",
    email: string,
    bookings: number,
    tx: Parameters<AuditService["log"]>[1] = this.db,
  ): Promise<void> {
    const row = await tx.dataRequest.create({
      data: {
        kind,
        emailHash: hashEmail(email),
        emailMasked: maskEmail(email),
        bookings,
        handledById: actor.id,
      },
    });
    await this.audit.log(
      {
        actor,
        action: kind === "export" ? "data.exported" : "data.deleted",
        entity: "DataRequest",
        entityId: row.id,
        after: { bookings },
      },
      tx,
    );
  }
}
