import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  CHECK_LABELS,
  type CheckDto,
  type CheckInput,
  type CheckKind,
  type ChecklistDto,
  checksNeeded,
  LAWYER_CHECKS,
  RECHECK_REGULATORS,
  registerTicks,
} from "@gal/shared";
import { AuditService } from "../common/audit.service.js";
import { assertNotLinked } from "../common/conflicts.js";
import type { AuthUser } from "../common/decorators.js";
import type { Prisma, Regulator } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { addDays, toLondon } from "../rules/london-time.js";
import { SettingsService } from "../settings/settings.service.js";

type Db = PrismaService | Prisma.TransactionClient;
export type CheckTarget = { entity: "firm" | "lawyer"; id: string };

const checkSelect = {
  kind: true,
  items: true,
  createdAt: true,
  checkedById: true,
} as const;

/** Still to do, in the order the checklist shows them. */
export const missingChecks = (needed: readonly CheckKind[], done: { kind: CheckKind }[]) =>
  needed.filter((kind) => !done.some((check) => check.kind === kind));

export const missingMessage = (missing: CheckKind[]) =>
  `Still to do: ${missing.map((kind) => CHECK_LABELS[kind].toLowerCase()).join(", ")}.`;

/** PRD 5.10: the four checks. A verifier ticks each; approval needs them all. */
@Injectable()
export class ChecksService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  private async toDtos(
    rows: { kind: CheckKind; items: string[]; createdAt: Date; checkedById: string | null }[],
  ): Promise<CheckDto[]> {
    const ids = [...new Set(rows.map((row) => row.checkedById).filter((id) => id !== null))];
    const people = await this.db.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    return rows.map((row) => ({
      kind: row.kind,
      items: row.items,
      by: people.find((person) => person.id === row.checkedById)?.name ?? null,
      at: row.createdAt.toISOString(),
    }));
  }

  async firmChecklist(firm: {
    id: string;
    accountType: "firm" | "individual";
    regulator: Regulator;
  }): Promise<ChecklistDto> {
    const rows = await this.db.verificationCheck.findMany({
      where: { firmId: firm.id, lawyerId: null },
      select: checkSelect,
      orderBy: { createdAt: "asc" },
    });
    return {
      needed: checksNeeded(firm.accountType),
      done: await this.toDtos(rows),
      registerTicks: registerTicks(
        firm.regulator,
        firm.accountType === "individual" ? "person" : "organisation",
        firm.accountType === "individual",
      ),
    };
  }

  /** Null for an individual account's lawyer: the account's checks cover them. */
  async lawyerChecklist(lawyer: {
    id: string;
    regulator: Regulator;
    firm: { accountType: "firm" | "individual" };
  }): Promise<ChecklistDto | null> {
    if (lawyer.firm.accountType === "individual") return null;
    const rows = await this.db.verificationCheck.findMany({
      where: { lawyerId: lawyer.id },
      select: checkSelect,
      orderBy: { createdAt: "asc" },
    });
    return {
      needed: [...LAWYER_CHECKS],
      done: await this.toDtos(rows),
      registerTicks: registerTicks(lawyer.regulator, "person", false),
    };
  }

  /** What a firm or lawyer still needs before approval. */
  async missing(db: Db, target: CheckTarget): Promise<CheckKind[]> {
    if (target.entity === "firm") {
      const firm = await db.firm.findUniqueOrThrow({
        where: { id: target.id },
        select: { accountType: true },
      });
      const done = await db.verificationCheck.findMany({
        where: { firmId: target.id, lawyerId: null },
        select: { kind: true },
      });
      return missingChecks(checksNeeded(firm.accountType), done);
    }
    const lawyer = await db.lawyerProfile.findUniqueOrThrow({
      where: { id: target.id },
      select: { firm: { select: { accountType: true } } },
    });
    if (lawyer.firm.accountType === "individual") return [];
    const done = await db.verificationCheck.findMany({
      where: { lawyerId: target.id },
      select: { kind: true },
    });
    return missingChecks(LAWYER_CHECKS, done);
  }

  /** BSB, CILEx and IAA: the date the next register re-check is due (PRD W11). */
  async nextRecheck(regulator: Regulator): Promise<Date | null> {
    if (!(RECHECK_REGULATORS as readonly string[]).includes(regulator)) return null;
    const { recheckDays } = await this.settings.get();
    return new Date(`${addDays(toLondon(new Date()).date, recheckDays)}T00:00:00Z`);
  }

  private async subject(target: CheckTarget) {
    if (target.entity === "firm") {
      const firm = await this.db.firm.findUnique({
        where: { id: target.id },
        select: {
          id: true,
          status: true,
          accountType: true,
          regulator: true,
          payoutName: true,
        },
      });
      if (!firm) throw new NotFoundException("Firm not found");
      return {
        firmId: firm.id,
        lawyerId: null,
        open: firm.status === "draft" || firm.status === "pending",
        needed: checksNeeded(firm.accountType) as CheckKind[],
        ticks: registerTicks(
          firm.regulator,
          firm.accountType === "individual" ? "person" : "organisation",
          firm.accountType === "individual",
        ),
        payoutName: firm.payoutName,
      };
    }
    const lawyer = await this.db.lawyerProfile.findUnique({
      where: { id: target.id },
      select: {
        id: true,
        firmId: true,
        status: true,
        regulator: true,
        firm: { select: { accountType: true } },
      },
    });
    if (!lawyer) throw new NotFoundException("Lawyer not found");
    if (lawyer.firm.accountType === "individual") {
      throw new UnprocessableEntityException(
        "An individual lawyer is checked on their account's page.",
      );
    }
    return {
      firmId: lawyer.firmId,
      lawyerId: lawyer.id,
      open: lawyer.status === "pending",
      needed: [...LAWYER_CHECKS] as CheckKind[],
      ticks: registerTicks(lawyer.regulator, "person", false),
      payoutName: null,
    };
  }

  async tick(actor: AuthUser, target: CheckTarget, input: CheckInput): Promise<void> {
    const subject = await this.subject(target);
    assertNotLinked(actor, subject.firmId);
    if (!subject.open) throw new ConflictException("Checks are only ticked before approval.");
    if (!subject.needed.includes(input.kind)) {
      throw new UnprocessableEntityException(
        `A ${CHECK_LABELS[input.kind].toLowerCase()} is not needed here.`,
      );
    }
    let items: string[] = [];
    if (input.kind === "register") {
      const keys = subject.ticks.map((tick) => tick.key);
      items = keys.filter((key) => input.items.includes(key));
      if (items.length !== keys.length) {
        throw new UnprocessableEntityException({
          message: "Some fields need fixing",
          fields: [
            {
              field: "items",
              message: "Tick every item. If one is not right, reject with the reason instead.",
            },
          ],
        });
      }
    }
    if (input.kind === "identity" && !subject.payoutName) {
      throw new UnprocessableEntityException(
        "The payout account is not set up yet, so there is no verified name to compare.",
      );
    }
    const video =
      input.kind === "video"
        ? await this.db.videoCheck.findFirst({
            where: { firmId: subject.firmId, status: "booked", startsAt: { lte: new Date() } },
            orderBy: { startsAt: "desc" },
          })
        : null;
    if (input.kind === "video" && !video) {
      throw new UnprocessableEntityException(
        "There is no video check that has started yet. The lawyer books one from their portal.",
      );
    }
    await this.db.$transaction(async (tx) => {
      await tx.verificationCheck.deleteMany({
        where: { firmId: subject.firmId, lawyerId: subject.lawyerId, kind: input.kind },
      });
      await tx.verificationCheck.create({
        data: {
          firmId: subject.firmId,
          lawyerId: subject.lawyerId,
          kind: input.kind,
          items,
          checkedById: actor.id,
        },
      });
      if (video) {
        await tx.videoCheck.update({ where: { id: video.id }, data: { status: "done" } });
      }
      await this.audit.log(
        {
          actor,
          action: "check.ticked",
          entity: subject.lawyerId ? "LawyerProfile" : "Firm",
          entityId: subject.lawyerId ?? subject.firmId,
          firmId: subject.firmId,
          after: { kind: input.kind, items },
        },
        tx,
      );
    });
  }

  async clear(actor: AuthUser, target: CheckTarget, kind: CheckKind): Promise<void> {
    const subject = await this.subject(target);
    assertNotLinked(actor, subject.firmId);
    if (!subject.open) throw new ConflictException("Checks are only changed before approval.");
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.verificationCheck.deleteMany({
        where: { firmId: subject.firmId, lawyerId: subject.lawyerId, kind },
      });
      if (count === 0) return;
      await this.audit.log(
        {
          actor,
          action: "check.cleared",
          entity: subject.lawyerId ? "LawyerProfile" : "Firm",
          entityId: subject.lawyerId ?? subject.firmId,
          firmId: subject.firmId,
          before: { kind },
        },
        tx,
      );
    });
  }
}
