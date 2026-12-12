import { ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  FIRM_LEGAL_KEYS,
  type FirmLegalDto,
  LEGAL_KEYS,
  LEGAL_LABELS,
  type LegalDocumentDto,
  type LegalKey,
  type LegalPublishInput,
} from "@gal/shared";
import { AuditService } from "../common/audit.service.js";
import type { AuthUser, FirmUser } from "../common/decorators.js";
import type { LegalDocument, Prisma } from "../generated/prisma/client.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.module.js";

const toDto = (row: LegalDocument): LegalDocumentDto => ({
  key: row.key as LegalKey,
  title: row.title,
  version: row.version,
  body: row.body,
  publishedAt: row.createdAt.toISOString(),
});

/** Terms, privacy, DPA and firm terms. Publishing never edits: it adds the next version. */
@Injectable()
export class LegalService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(NotificationsService) private readonly notify: NotificationsService,
  ) {}

  private latest(key: LegalKey, tx: Prisma.TransactionClient = this.db) {
    return tx.legalDocument.findFirst({ where: { key }, orderBy: { version: "desc" } });
  }

  /** The version a consent is recorded against. "0" if nothing has been published yet. */
  async currentVersion(key: LegalKey, tx?: Prisma.TransactionClient): Promise<string> {
    return String((await this.latest(key, tx))?.version ?? 0);
  }

  async document(key: LegalKey): Promise<LegalDocumentDto> {
    const row = await this.latest(key);
    if (!row) throw new NotFoundException("This document has not been published yet");
    return toDto(row);
  }

  /** The newest version of every document, in a fixed order. */
  async all(): Promise<LegalDocumentDto[]> {
    const rows = await Promise.all(LEGAL_KEYS.map((key) => this.latest(key)));
    return rows.filter((row) => row !== null).map(toDto);
  }

  async history(key: LegalKey): Promise<LegalDocumentDto[]> {
    const rows = await this.db.legalDocument.findMany({
      where: { key },
      orderBy: { version: "desc" },
    });
    return rows.map(toDto);
  }

  /** What the firm's owner has to accept, and what the firm accepted last. */
  async firmLegal(firmId: string): Promise<FirmLegalDto[]> {
    const out: FirmLegalDto[] = [];
    for (const key of FIRM_LEGAL_KEYS) {
      const row = await this.latest(key);
      if (!row) continue;
      const consents = await this.db.consent.findMany({
        where: { firmId, documentKey: key },
        orderBy: { createdAt: "desc" },
        select: { version: true, createdAt: true },
      });
      const last = consents[0];
      const current = consents.some((consent) => consent.version === String(row.version));
      out.push({
        ...toDto(row),
        acceptedVersion: last ? Number(last.version) || null : null,
        acceptedAt: last?.createdAt.toISOString() ?? null,
        needsAcceptance: !current,
      });
    }
    return out;
  }

  async needsAcceptance(firmId: string): Promise<boolean> {
    return (await this.firmLegal(firmId)).some((document) => document.needsAcceptance);
  }

  /** A-25: a verifier must accept the newest declaration before using the admin panel. */
  async declarationNeeded(userId: string): Promise<boolean> {
    const version = await this.currentVersion("verifier_declaration");
    if (version === "0") return true;
    const consent = await this.db.consent.findFirst({
      where: { userId, documentKey: "verifier_declaration", version },
      select: { id: true },
    });
    return consent === null;
  }

  async acceptDeclaration(user: AuthUser, ip: string): Promise<void> {
    const version = await this.currentVersion("verifier_declaration");
    if (version === "0") {
      throw new NotFoundException("The declaration has not been published yet");
    }
    if (!(await this.declarationNeeded(user.id))) return;
    await this.db.consent.create({
      data: { documentKey: "verifier_declaration", version, userId: user.id, ip },
    });
  }

  /** The owner accepts the newest firm terms and DPA for the firm. */
  async accept(user: FirmUser, ip: string): Promise<void> {
    if (user.role !== "owner") {
      throw new ForbiddenException("Only the firm's owner can accept these");
    }
    const waiting = (await this.firmLegal(user.firmId)).filter((d) => d.needsAcceptance);
    if (waiting.length === 0) return;
    await this.db.consent.createMany({
      data: waiting.map((document) => ({
        documentKey: document.key,
        version: String(document.version),
        userId: user.id,
        firmId: user.firmId,
        ip,
      })),
    });
  }

  /** A new version. Firms that are past sign-up are asked to accept firm documents again. */
  async publish(
    actor: AuthUser,
    key: LegalKey,
    input: LegalPublishInput,
  ): Promise<LegalDocumentDto> {
    const row = await this.db.$transaction(async (tx) => {
      const version = ((await this.latest(key, tx))?.version ?? 0) + 1;
      const created = await tx.legalDocument.create({
        data: { key, version, title: input.title, body: input.body, publishedById: actor.id },
      });
      await this.audit.log(
        {
          actor,
          action: "legal.published",
          entity: "LegalDocument",
          entityId: created.id,
          after: { key, version },
        },
        tx,
      );
      return created;
    });

    if ((FIRM_LEGAL_KEYS as readonly string[]).includes(key) && row.version > 1) {
      const owners = await this.db.firmMember.findMany({
        where: {
          role: "owner",
          removedAt: null,
          firm: { status: { in: ["pending", "approved", "suspended"] } },
        },
        select: { firmId: true, user: { select: { email: true } } },
      });
      for (const owner of owners) {
        await this.notify.email({
          to: owner.user.email,
          firmId: owner.firmId,
          subject: `Please accept the new ${LEGAL_LABELS[key]}`,
          text: [
            `We have published version ${row.version} of the ${LEGAL_LABELS[key]}.`,
            "Log in to read and accept it for your firm:",
            this.notify.link("/portal/legal"),
          ].join("\n"),
        });
      }
    }
    return toDto(row);
  }
}
