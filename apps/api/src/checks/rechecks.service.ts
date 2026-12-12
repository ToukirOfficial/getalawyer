import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { RECHECK_OVERDUE_DAYS, type RecheckDto, registerTicks } from "@gal/shared";
import { VerificationService } from "../admin/verification.service.js";
import { AuditService } from "../common/audit.service.js";
import { assertNotLinked } from "../common/conflicts.js";
import type { AuthUser } from "../common/decorators.js";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { addDays, toLondon } from "../rules/london-time.js";
import { toRegister } from "../rules/regulators.js";
import { ChecksService } from "./checks.service.js";

const recheckInclude = {
  firm: {
    select: {
      id: true,
      name: true,
      accountType: true,
      regulator: true,
      regulatorNumber: true,
      iaaLevel: true,
      iaaCategories: true,
    },
  },
  lawyer: {
    select: {
      id: true,
      regulator: true,
      regulatorNumber: true,
      iaaLevel: true,
      iaaCategories: true,
      member: { select: { user: { select: { name: true } } } },
    },
  },
} satisfies Prisma.RecheckInclude;
type RecheckRow = Prisma.RecheckGetPayload<{ include: typeof recheckInclude }>;

const dateOnly = (day: string) => new Date(`${day}T00:00:00Z`);
const today = () => toLondon(new Date()).date;

/** PRD W11: the 90-day register re-check for BSB, CILEx and IAA accounts and lawyers. */
@Injectable()
export class RechecksService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ChecksService) private readonly checks: ChecksService,
    @Inject(VerificationService) private readonly verification: VerificationService,
  ) {}

  private toDto(row: RecheckRow, day: string): RecheckDto {
    const individual = row.firm.accountType === "individual";
    const subject = row.lawyer
      ? { ...row.lawyer, kind: "person" as const }
      : { ...row.firm, kind: individual ? ("person" as const) : ("organisation" as const) };
    return {
      id: row.id,
      dueOn: row.dueOn.toISOString().slice(0, 10),
      overdue: row.dueOn < dateOnly(addDays(day, -RECHECK_OVERDUE_DAYS)),
      firm: { id: row.firm.id, name: row.firm.name },
      lawyer: row.lawyer ? { id: row.lawyer.id, name: row.lawyer.member.user.name } : null,
      register: toRegister({ ...subject, number: subject.regulatorNumber }, subject.kind),
      registerTicks: registerTicks(subject.regulator, subject.kind, individual && !row.lawyer),
    };
  }

  /** Oldest first. A staff member never sees their linked firm's tasks. */
  async list(actor: AuthUser): Promise<RecheckDto[]> {
    const rows = await this.db.recheck.findMany({
      where: {
        doneAt: null,
        ...(actor.linkedFirmId ? { firmId: { not: actor.linkedFirmId } } : {}),
      },
      include: recheckInclude,
      orderBy: [{ dueOn: "asc" }, { createdAt: "asc" }],
      take: 200,
    });
    const day = today();
    return rows.map((row) => this.toDto(row, day));
  }

  /** For the admin dashboard: open tasks, and those 14 days past due. */
  async counts(): Promise<{ open: number; overdue: number }> {
    const cutoff = dateOnly(addDays(today(), -RECHECK_OVERDUE_DAYS));
    const [open, overdue] = await Promise.all([
      this.db.recheck.count({ where: { doneAt: null } }),
      this.db.recheck.count({ where: { doneAt: null, dueOn: { lt: cutoff } } }),
    ]);
    return { open, overdue };
  }

  private async open(actor: AuthUser, id: string): Promise<RecheckRow> {
    const row = await this.db.recheck.findUnique({ where: { id }, include: recheckInclude });
    if (!row) throw new NotFoundException("Re-check not found");
    assertNotLinked(actor, row.firmId);
    if (row.doneAt) throw new ConflictException("This re-check is already done.");
    return row;
  }

  /** Still valid: the task is closed and the next one is due in 90 days. */
  async pass(actor: AuthUser, id: string, items: string[]): Promise<void> {
    const row = await this.open(actor, id);
    const keys = this.toDto(row, today()).registerTicks.map((tick) => tick.key);
    if (!keys.every((key) => items.includes(key))) {
      throw new UnprocessableEntityException({
        message: "Some fields need fixing",
        fields: [
          {
            field: "items",
            message: "Tick every item. If one is not right, fail the re-check with the reason.",
          },
        ],
      });
    }
    const next = await this.checks.nextRecheck((row.lawyer ?? row.firm).regulator);
    await this.db.$transaction(async (tx) => {
      await tx.recheck.update({
        where: { id },
        data: { result: "passed", doneAt: new Date(), doneById: actor.id },
      });
      if (row.lawyer) {
        await tx.lawyerProfile.update({
          where: { id: row.lawyer.id },
          data: { recheckDueOn: next },
        });
      } else {
        await tx.firm.update({ where: { id: row.firmId }, data: { recheckDueOn: next } });
      }
      await this.audit.log(
        {
          actor,
          action: "recheck.passed",
          entity: row.lawyer ? "LawyerProfile" : "Firm",
          entityId: row.lawyer?.id ?? row.firmId,
          firmId: row.firmId,
          after: { items: keys, nextOn: next?.toISOString().slice(0, 10) ?? null },
        },
        tx,
      );
    });
  }

  /** Not valid: suspend with the reason, email the firm, log it. */
  async fail(actor: AuthUser, id: string, reason: string): Promise<void> {
    const row = await this.open(actor, id);
    const why = `Register re-check: ${reason}`;
    const subject = row.lawyer
      ? await this.db.lawyerProfile.findUniqueOrThrow({
          where: { id: row.lawyer.id },
          select: { status: true },
        })
      : await this.db.firm.findUniqueOrThrow({
          where: { id: row.firmId },
          select: { status: true },
        });
    // Suspending sends the email and writes its own audit line.
    if (subject.status === "approved") {
      if (row.lawyer) await this.verification.suspendLawyer(actor, row.lawyer.id, why);
      else await this.verification.suspendFirm(actor, row.firmId, why);
    }
    await this.db.$transaction(async (tx) => {
      await tx.recheck.update({
        where: { id },
        data: { result: "failed", reason, doneAt: new Date(), doneById: actor.id },
      });
      if (row.lawyer) {
        await tx.lawyerProfile.update({
          where: { id: row.lawyer.id },
          data: { recheckDueOn: null },
        });
      } else {
        await tx.firm.update({ where: { id: row.firmId }, data: { recheckDueOn: null } });
      }
      await this.audit.log(
        {
          actor,
          action: "recheck.failed",
          entity: row.lawyer ? "LawyerProfile" : "Firm",
          entityId: row.lawyer?.id ?? row.firmId,
          firmId: row.firmId,
          after: { reason },
        },
        tx,
      );
    });
  }
}
