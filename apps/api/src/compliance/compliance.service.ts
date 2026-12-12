import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import { DOCUMENT_TYPE_LABELS } from "@gal/shared";
import { AuditService } from "../common/audit.service.js";
import type { Prisma } from "../generated/prisma/client.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { QueueService } from "../queue/queue.service.js";
import { complianceDay, daysUntil, reminderDue } from "../rules/compliance.js";
import { SraService } from "../sra/sra.service.js";
import { createDueRechecks } from "../checks/recheck-tasks.js";

const JOB = "compliance";
const SIGN_OFF = ["", "Get A Lawyer"];

const ukDate = (date: Date): string =>
  date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

const documentInclude = {
  firm: { select: { name: true } },
  lawyer: {
    select: {
      id: true,
      status: true,
      member: { select: { removedAt: true, user: { select: { name: true, email: true } } } },
    },
  },
} satisfies Prisma.DocumentInclude;
type DocumentRow = Prisma.DocumentGetPayload<{ include: typeof documentInclude }>;

/** An approved document that covers the given UK day. */
const coversDay = (day: string) =>
  ({
    status: "approved",
    expiresOn: { gte: new Date(`${day}T00:00:00Z`) },
  }) satisfies Prisma.DocumentWhereInput;

/**
 * The nightly compliance job (PRD W10, S-12): expiry reminders 30 and 7 days ahead, expired
 * documents marked and their firm or lawyer suspended, and the SRA register checked again.
 * It looks every hour and does the work once per UK day, from 03:00.
 */
@Injectable()
export class ComplianceService implements OnModuleInit {
  private readonly logger = new Logger("Compliance");

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(QueueService) private readonly queue: QueueService,
    @Inject(NotificationsService) private readonly notify: NotificationsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SraService) private readonly sra: SraService,
  ) {}

  onModuleInit(): void {
    this.queue.register("compliance.tick", async () => {
      await this.tick(new Date());
    });
    this.queue.every("compliance.tick", 60);
  }

  /** Public for tests. Runs the day's work if it has not run yet. */
  async tick(now: Date): Promise<boolean> {
    const day = complianceDay(now);
    const last = await this.db.jobRun.findUnique({ where: { name: JOB } });
    if (last && last.lastRunOn.toISOString().slice(0, 10) >= day) return false;
    await this.run(day);
    const lastRunOn = new Date(`${day}T00:00:00Z`);
    await this.db.jobRun.upsert({
      where: { name: JOB },
      create: { name: JOB, lastRunOn },
      update: { lastRunOn },
    });
    return true;
  }

  /** Every step, for one UK day. Each step can run again safely. */
  async run(day: string): Promise<void> {
    await this.remind(day);
    await this.expire(day);
    const suspended = [
      ...(await this.suspendUncovered(day)),
      ...(await this.syncRegister(day)),
      ...(await this.syncFreelance(day)),
    ];
    const rechecks = await createDueRechecks(this.db, day);
    if (rechecks > 0) this.logger.log(`${rechecks} register re-checks are now due`);
    if (suspended.length > 0) {
      await this.notify.emailAll(await this.notify.platformAdmins(), {
        subject: `Nightly check: ${suspended.length} suspended`,
        text: [
          "The nightly compliance check suspended:",
          "",
          ...suspended.map((line) => `- ${line}`),
          "",
          this.notify.link("/admin"),
        ].join("\n"),
      });
    }
    this.logger.log(`Compliance check for ${day} done, ${suspended.length} suspended`);
  }

  /** Who hears about a document: the firm's managers, and the lawyer for their certificate. */
  private async recipients(row: DocumentRow): Promise<string[]> {
    const managers = await this.notify.firmManagers(row.firmId);
    const lawyer = row.lawyer && !row.lawyer.member.removedAt ? [row.lawyer.member.user.email] : [];
    return [...lawyer, ...managers];
  }

  private label(row: DocumentRow): string {
    const type = DOCUMENT_TYPE_LABELS[row.type].toLowerCase();
    return row.lawyer ? `${row.lawyer.member.user.name}'s ${type}` : `${row.firm.name}'s ${type}`;
  }

  /** Is a newer approved document of the same kind already in place? Then this one is replaced. */
  private async replaced(row: DocumentRow): Promise<boolean> {
    const newer = await this.db.document.count({
      where: {
        firmId: row.firmId,
        lawyerId: row.lawyerId,
        type: row.type,
        status: "approved",
        expiresOn: { gt: row.expiresOn },
      },
    });
    return newer > 0;
  }

  private async remind(day: string): Promise<void> {
    const rows = await this.db.document.findMany({
      where: {
        status: "approved",
        expiresOn: {
          gte: new Date(`${day}T00:00:00Z`),
          lte: new Date(Date.parse(`${day}T00:00:00Z`) + 30 * 86_400_000),
        },
        OR: [{ reminder30SentAt: null }, { reminder7SentAt: null }],
      },
      include: documentInclude,
    });
    for (const row of rows) {
      const due = reminderDue(daysUntil(day, row.expiresOn), {
        thirty: row.reminder30SentAt !== null,
        seven: row.reminder7SentAt !== null,
      });
      if (!due || (await this.replaced(row))) continue;
      // Marking the 7-day one also marks the 30-day one, so a late upload never gets both.
      const now = new Date();
      await this.db.document.update({
        where: { id: row.id },
        data:
          due === "seven"
            ? { reminder7SentAt: now, reminder30SentAt: row.reminder30SentAt ?? now }
            : { reminder30SentAt: now },
      });
      await this.notify.emailAll(await this.recipients(row), {
        firmId: row.firmId,
        subject: `Expires ${ukDate(row.expiresOn)}: ${this.label(row)}`,
        text: [
          `${this.label(row)} expires on ${ukDate(row.expiresOn)}.`,
          "",
          row.lawyer
            ? "If a new one is not approved by then, the lawyer is suspended: hidden from clients, unable to go online and unable to take new bookings."
            : "If new cover is not approved by then, the firm is suspended: hidden from clients, its lawyers cannot go online and it cannot take new bookings.",
          "",
          "Upload the new document here:",
          this.notify.link("/portal/documents"),
          ...SIGN_OFF,
        ].join("\n"),
      });
    }
  }

  /** Documents past their date are marked expired. Their owners are told. */
  private async expire(day: string): Promise<void> {
    const rows = await this.db.document.findMany({
      where: {
        status: { in: ["approved", "pending"] },
        expiresOn: { lt: new Date(`${day}T00:00:00Z`) },
      },
      include: documentInclude,
    });
    for (const row of rows) {
      await this.db.$transaction(async (tx) => {
        await tx.document.update({ where: { id: row.id }, data: { status: "expired" } });
        await this.audit.log(
          {
            actor: null,
            action: "document.expired",
            entity: "Document",
            entityId: row.id,
            firmId: row.firmId,
            before: { status: row.status },
            after: { status: "expired", type: row.type },
          },
          tx,
        );
      });
      // A pending one that ran out was never in force: nobody needs telling.
      if (row.status !== "approved" || (await this.replaced(row))) continue;
      await this.notify.emailAll(await this.recipients(row), {
        firmId: row.firmId,
        subject: `Expired: ${this.label(row)}`,
        text: [
          `${this.label(row)} expired on ${ukDate(row.expiresOn)}.`,
          "",
          "Upload the new document so we can check it:",
          this.notify.link("/portal/documents"),
          ...SIGN_OFF,
        ].join("\n"),
      });
    }
  }

  /**
   * An approved firm with no approved insurance for today, or an approved lawyer with no
   * approved certificate for today, is suspended (PRD 5.10). Returns what it suspended.
   */
  private async suspendUncovered(day: string): Promise<string[]> {
    const done: string[] = [];
    const firms = await this.db.firm.findMany({
      where: {
        status: "approved",
        documents: { none: { type: "insurance", lawyerId: null, ...coversDay(day) } },
      },
      select: { id: true, name: true },
    });
    for (const firm of firms) {
      await this.suspendFirm(
        firm,
        "document",
        "The firm's insurance has expired. Upload the new certificate to be checked.",
      );
      done.push(`${firm.name}: insurance expired`);
    }
    const lawyers = await this.db.lawyerProfile.findMany({
      where: {
        status: "approved",
        member: { removedAt: null },
        documents: { none: { type: "practising_certificate", ...coversDay(day) } },
      },
      select: {
        id: true,
        firmId: true,
        firm: { select: { name: true } },
        member: { select: { user: { select: { name: true, email: true } } } },
      },
    });
    for (const lawyer of lawyers) {
      const reason = "The practising certificate has expired. Upload the new one to be checked.";
      await this.db.$transaction(async (tx) => {
        await tx.lawyerProfile.update({
          where: { id: lawyer.id },
          data: { status: "suspended", rejectionReason: reason, autoSuspension: "document" },
        });
        await this.audit.log(
          {
            actor: null,
            action: "lawyer.suspended",
            entity: "LawyerProfile",
            entityId: lawyer.id,
            firmId: lawyer.firmId,
            before: { status: "approved" },
            after: { status: "suspended", reason, by: "compliance" },
          },
          tx,
        );
      });
      const name = lawyer.member.user.name;
      await this.notify.emailAll(
        [lawyer.member.user.email, ...(await this.notify.firmManagers(lawyer.firmId))],
        {
          firmId: lawyer.firmId,
          subject: `${name}: suspended`,
          text: [
            `${name} is suspended: hidden from clients, unable to go online and unable to take new bookings. Existing bookings stay.`,
            `Reason: ${reason}`,
            "",
            "The suspension is lifted as soon as the new certificate is approved:",
            this.notify.link("/portal/documents"),
            ...SIGN_OFF,
          ].join("\n"),
        },
      );
      done.push(`${name} (${lawyer.firm.name}): certificate expired`);
    }
    return done;
  }

  private async suspendFirm(
    firm: { id: string; name: string },
    kind: "document" | "register",
    reason: string,
  ): Promise<void> {
    await this.db.$transaction(async (tx) => {
      await tx.firm.update({
        where: { id: firm.id },
        data: { status: "suspended", suspendedReason: reason, autoSuspension: kind },
      });
      await this.audit.log(
        {
          actor: null,
          action: "firm.suspended",
          entity: "Firm",
          entityId: firm.id,
          firmId: firm.id,
          before: { status: "approved" },
          after: { status: "suspended", reason, by: "compliance" },
        },
        tx,
      );
    });
    await this.notify.emailAll(await this.notify.firmManagers(firm.id), {
      firmId: firm.id,
      subject: `${firm.name} is suspended`,
      text: [
        "Your firm is suspended: it is hidden, its lawyers cannot go online and it cannot take new bookings. Existing bookings stay.",
        `Reason: ${reason}`,
        "",
        kind === "document"
          ? "The suspension is lifted as soon as the new document is approved:"
          : "Please contact us if you think this is wrong:",
        this.notify.link(kind === "document" ? "/portal/documents" : "/portal"),
        ...SIGN_OFF,
      ].join("\n"),
    });
  }

  /** The daily SRA check (S-11): a firm the register no longer shows as authorised is suspended. */
  private async syncRegister(day: string): Promise<string[]> {
    const done: string[] = [];
    const since = new Date(`${day}T00:00:00Z`);
    const firms = await this.db.firm.findMany({
      where: {
        regulator: "sra",
        accountType: "firm",
        status: { in: ["approved", "suspended"] },
        OR: [{ sraCheckedAt: { lt: since } }, { sraCheckedAt: null }],
      },
      select: { id: true, name: true, regulatorNumber: true, status: true, sraAuthorised: true },
    });
    for (const firm of firms) {
      let entry;
      try {
        entry = await this.sra.lookup(firm.regulatorNumber);
      } catch (error) {
        // The register being down is never a reason to suspend anyone.
        this.logger.error(
          `SRA look-up failed for ${firm.regulatorNumber}: ${(error as Error).message}`,
        );
        continue;
      }
      const authorised = entry?.authorised ?? false;
      await this.db.firm.update({
        where: { id: firm.id },
        data: {
          sraAuthorised: authorised,
          sraCheckedAt: new Date(),
          ...(entry ? { sraName: entry.name, sraData: { offices: entry.offices } } : {}),
        },
      });
      if (firm.sraAuthorised !== authorised) {
        await this.audit.log({
          actor: null,
          action: "firm.sra_changed",
          entity: "Firm",
          entityId: firm.id,
          firmId: firm.id,
          before: { authorised: firm.sraAuthorised },
          after: { authorised, found: entry !== null },
        });
      }
      if (!authorised && firm.status === "approved") {
        await this.suspendFirm(
          firm,
          "register",
          entry
            ? "The SRA register no longer shows the firm as authorised."
            : "The firm's SRA number is no longer on the SRA register.",
        );
        done.push(`${firm.name}: not authorised on the SRA register`);
      }
    }
    return done;
  }

  /**
   * The daily SRA check for individual accounts (PRD 5.10): the solicitor must still be
   * practising and shown as freelance, or the account is suspended.
   */
  private async syncFreelance(day: string): Promise<string[]> {
    const done: string[] = [];
    const since = new Date(`${day}T00:00:00Z`);
    const firms = await this.db.firm.findMany({
      where: {
        regulator: "sra",
        accountType: "individual",
        status: { in: ["approved", "suspended"] },
        OR: [{ sraCheckedAt: { lt: since } }, { sraCheckedAt: null }],
      },
      select: { id: true, name: true, regulatorNumber: true, status: true, sraAuthorised: true },
    });
    for (const firm of firms) {
      let entry;
      try {
        entry = await this.sra.lookupSolicitor(firm.regulatorNumber);
      } catch (error) {
        this.logger.error(
          `SRA look-up failed for ${firm.regulatorNumber}: ${(error as Error).message}`,
        );
        continue;
      }
      const valid = entry !== null && entry.practising && entry.freelance;
      await this.db.firm.update({
        where: { id: firm.id },
        data: {
          sraAuthorised: valid,
          sraCheckedAt: new Date(),
          ...(entry ? { sraName: entry.name } : {}),
        },
      });
      if (firm.sraAuthorised !== valid) {
        await this.audit.log({
          actor: null,
          action: "firm.sra_changed",
          entity: "Firm",
          entityId: firm.id,
          firmId: firm.id,
          before: { authorised: firm.sraAuthorised },
          after: {
            authorised: valid,
            found: entry !== null,
            practising: entry?.practising ?? false,
            freelance: entry?.freelance ?? false,
          },
        });
      }
      if (!valid && firm.status === "approved") {
        await this.suspendFirm(
          firm,
          "register",
          !entry
            ? "Your SRA number is no longer on the SRA register."
            : !entry.practising
              ? "The SRA register no longer shows you as practising."
              : "The SRA register no longer shows you as a freelance solicitor, so you cannot have an individual account.",
        );
        done.push(`${firm.name}: no longer a practising freelance solicitor`);
      }
    }
    return done;
  }

  /**
   * After a document is approved: a firm or lawyer the nightly job suspended for an expired
   * document goes live again once everything it needs is approved and in date (PRD W10.5).
   */
  async liftIfCovered(documentId: string): Promise<void> {
    const document = await this.db.document.findUnique({
      where: { id: documentId },
      select: { firmId: true, lawyerId: true, type: true },
    });
    if (!document) return;
    const today = complianceDay(new Date());
    if (document.type === "insurance") {
      const firm = await this.db.firm.findFirst({
        where: {
          id: document.firmId,
          status: "suspended",
          autoSuspension: "document",
          documents: { some: { type: "insurance", lawyerId: null, ...coversDay(today) } },
        },
        select: { id: true, name: true },
      });
      if (!firm) return;
      await this.db.$transaction(async (tx) => {
        await tx.firm.update({
          where: { id: firm.id },
          data: { status: "approved", suspendedReason: null, autoSuspension: null },
        });
        await this.audit.log(
          {
            actor: null,
            action: "firm.approved",
            entity: "Firm",
            entityId: firm.id,
            firmId: firm.id,
            before: { status: "suspended" },
            after: { status: "approved", by: "new document approved" },
          },
          tx,
        );
      });
      await this.notify.emailAll(await this.notify.firmManagers(firm.id), {
        firmId: firm.id,
        subject: `${firm.name} is live again`,
        text: [
          "Your new insurance is approved, so the suspension is lifted.",
          this.notify.link("/portal"),
        ].join("\n"),
      });
      return;
    }
    if (!document.lawyerId) return;
    const lawyer = await this.db.lawyerProfile.findFirst({
      where: {
        id: document.lawyerId,
        status: "suspended",
        autoSuspension: "document",
        documents: { some: { type: "practising_certificate", ...coversDay(today) } },
      },
      select: {
        id: true,
        firmId: true,
        member: { select: { user: { select: { name: true, email: true } } } },
      },
    });
    if (!lawyer) return;
    await this.db.$transaction(async (tx) => {
      await tx.lawyerProfile.update({
        where: { id: lawyer.id },
        data: { status: "approved", rejectionReason: null, autoSuspension: null },
      });
      await this.audit.log(
        {
          actor: null,
          action: "lawyer.approved",
          entity: "LawyerProfile",
          entityId: lawyer.id,
          firmId: lawyer.firmId,
          before: { status: "suspended" },
          after: { status: "approved", by: "new document approved" },
        },
        tx,
      );
    });
    await this.notify.emailAll(
      [lawyer.member.user.email, ...(await this.notify.firmManagers(lawyer.firmId))],
      {
        firmId: lawyer.firmId,
        subject: `${lawyer.member.user.name}: live again`,
        text: ["The new practising certificate is approved, so the suspension is lifted."].join(
          "\n",
        ),
      },
    );
  }
}
