import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import type {
  AdminFirmDto,
  AdminFirmQuery,
  AdminFirmRowDto,
  AdminLawyerDto,
  AdminLawyerQuery,
  AdminLawyerRowDto,
  Page,
  Regulator,
  Role,
  VerificationQueueDto,
} from "@gal/shared";
import { AuditService } from "../common/audit.service.js";
import type { AuthUser } from "../common/decorators.js";
import { documentInclude, toDocumentDto } from "../documents/documents.service.js";
import { OnboardingService, startOfToday } from "../firms/onboarding.service.js";
import type { FirmStatus, LawyerStatus, Prisma } from "../generated/prisma/client.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.module.js";
import type { SraOffice } from "../sra/sra.service.js";

const PAGE_SIZE = 25;

/** The public registers an admin checks a firm or lawyer against. */
export const REGISTERS: Record<Regulator, string> = {
  sra: "https://www.sra.org.uk/consumers/register/",
  bsb: "https://www.barstandardsboard.org.uk/",
  cilex: "https://cilexregulation.org.uk/",
};

const firmRowInclude = {
  offices: { select: { town: true }, orderBy: { createdAt: "asc" }, take: 1 },
  _count: { select: { lawyers: true } },
} satisfies Prisma.FirmInclude;
type FirmRow = Prisma.FirmGetPayload<{ include: typeof firmRowInclude }>;

const toFirmRow = (firm: FirmRow): AdminFirmRowDto => ({
  id: firm.id,
  name: firm.name,
  sraNumber: firm.sraNumber,
  status: firm.status,
  town: firm.offices[0]?.town ?? null,
  lawyers: firm._count.lawyers,
  submittedAt: firm.submittedAt?.toISOString() ?? null,
  createdAt: firm.createdAt.toISOString(),
});

const lawyerRowInclude = {
  member: { select: { user: { select: { name: true, email: true } } } },
  firm: { select: { id: true, name: true, status: true } },
} satisfies Prisma.LawyerProfileInclude;
type LawyerRow = Prisma.LawyerProfileGetPayload<{ include: typeof lawyerRowInclude }>;

const toLawyerRow = (lawyer: LawyerRow): AdminLawyerRowDto => ({
  id: lawyer.id,
  name: lawyer.member.user.name,
  email: lawyer.member.user.email,
  firm: lawyer.firm,
  status: lawyer.status,
  regulator: lawyer.regulator,
  regulatorNumber: lawyer.regulatorNumber,
  createdAt: lawyer.createdAt.toISOString(),
});

const memberRole = (role: "owner" | "admin" | "lawyer"): Role =>
  role === "admin" ? "firm_admin" : role;

/** A document that can still count: waiting or approved, and in date. */
const liveDocument = {
  status: { in: ["pending", "approved"] },
  expiresOn: { gt: startOfToday() },
} satisfies Prisma.DocumentWhereInput;

/** PRD 5.10 and W1 step 6: admin checks firms and lawyers, then approves, rejects or suspends. */
@Injectable()
export class VerificationService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(OnboardingService) private readonly onboarding: OnboardingService,
    @Inject(NotificationsService) private readonly notify: NotificationsService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async queue(): Promise<VerificationQueueDto> {
    const [firms, lawyers, documents] = await Promise.all([
      this.db.firm.findMany({
        where: { status: "pending" },
        include: firmRowInclude,
        orderBy: { submittedAt: "asc" },
        take: 100,
      }),
      // Lawyers of firms that have not been sent for review yet are not ready to check.
      this.db.lawyerProfile.findMany({
        where: {
          status: "pending",
          member: { removedAt: null },
          firm: { status: { in: ["pending", "approved"] } },
        },
        include: lawyerRowInclude,
        orderBy: { updatedAt: "asc" },
        take: 100,
      }),
      this.db.document.findMany({
        where: {
          status: "pending",
          OR: [
            { lawyerId: null, firm: { status: { in: ["approved", "suspended"] } } },
            { lawyer: { status: { in: ["approved", "suspended"] } } },
          ],
        },
        include: { ...documentInclude, firm: { select: { id: true, name: true } } },
        orderBy: { createdAt: "asc" },
        take: 100,
      }),
    ]);
    return {
      firms: firms.map(toFirmRow),
      lawyers: lawyers.map(toLawyerRow),
      documents: documents.map((row) => ({ ...toDocumentDto(row), firm: row.firm })),
    };
  }

  async firms(q: AdminFirmQuery): Promise<Page<AdminFirmRowDto>> {
    const where: Prisma.FirmWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.q
        ? {
            OR: [
              { name: { contains: q.q, mode: "insensitive" } },
              { sraNumber: { contains: q.q } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.db.firm.findMany({
        where,
        include: firmRowInclude,
        orderBy: { createdAt: "desc" },
        skip: (q.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.db.firm.count({ where }),
    ]);
    return { items: rows.map(toFirmRow), total, page: q.page, pageSize: PAGE_SIZE };
  }

  async firm(id: string): Promise<AdminFirmDto> {
    const firm = await this.db.firm.findUnique({
      where: { id },
      include: {
        offices: { orderBy: { createdAt: "asc" } },
        areas: { select: { area: { select: { name: true } } } },
        members: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            role: true,
            removedAt: true,
            user: { select: { name: true, email: true } },
          },
        },
        lawyers: { include: lawyerRowInclude, orderBy: { createdAt: "asc" } },
        documents: { include: documentInclude, orderBy: { createdAt: "desc" }, take: 100 },
      },
    });
    if (!firm) throw new NotFoundException("Firm not found");
    const sra = firm.sraData as { offices?: SraOffice[] } | null;
    return {
      id: firm.id,
      name: firm.name,
      slug: firm.slug,
      sraNumber: firm.sraNumber,
      status: firm.status,
      phone: firm.phone,
      about: firm.about,
      website: firm.website,
      vatNote: firm.vatNote,
      languages: firm.languages,
      logoFileId: firm.logoFileId,
      areas: firm.areas.map((a) => a.area.name),
      offices: firm.offices.map((o) => ({
        id: o.id,
        line1: o.line1,
        line2: o.line2,
        town: o.town,
        postcode: o.postcode,
      })),
      rejectionReason: firm.rejectionReason,
      suspendedReason: firm.suspendedReason,
      submittedAt: firm.submittedAt?.toISOString() ?? null,
      approvedAt: firm.approvedAt?.toISOString() ?? null,
      registerConfirmedAt: firm.registerConfirmedAt?.toISOString() ?? null,
      createdAt: firm.createdAt.toISOString(),
      sra: {
        name: firm.sraName,
        authorised: firm.sraAuthorised,
        checkedAt: firm.sraCheckedAt.toISOString(),
        registerUrl: REGISTERS.sra,
        offices: sra?.offices ?? [],
      },
      steps: await this.onboarding.steps(firm.id),
      members: firm.members.map((m) => ({
        id: m.id,
        name: m.user.name,
        email: m.user.email,
        role: memberRole(m.role),
        removed: m.removedAt !== null,
      })),
      lawyers: firm.lawyers.map(toLawyerRow),
      documents: firm.documents.map(toDocumentDto),
    };
  }

  /** One status move for a firm, with its audit line and its email, in one place. */
  private async moveFirm(
    actor: AuthUser,
    id: string,
    from: FirmStatus[],
    to: FirmStatus,
    opts: {
      data?: Prisma.FirmUpdateInput;
      reason?: string;
      check?: (tx: Prisma.TransactionClient) => Promise<void>;
      subject: (name: string) => string;
      lines: string[];
    },
  ): Promise<void> {
    const firm = await this.db.firm.findUnique({ where: { id } });
    if (!firm) throw new NotFoundException("Firm not found");
    if (!from.includes(firm.status)) {
      throw new ConflictException(`This cannot be done while the firm is "${firm.status}"`);
    }
    await this.db.$transaction(async (tx) => {
      await opts.check?.(tx);
      await tx.firm.update({ where: { id }, data: { status: to, ...opts.data } });
      await this.audit.log(
        {
          actor,
          action: `firm.${to}`,
          entity: "Firm",
          entityId: id,
          firmId: id,
          before: { status: firm.status },
          after: { status: to, ...(opts.reason ? { reason: opts.reason } : {}) },
        },
        tx,
      );
    });
    await this.notify.emailAll(await this.notify.firmManagers(id), {
      firmId: id,
      subject: opts.subject(firm.name),
      text: opts.lines.join("\n"),
    });
  }

  /** Approve needs the tick: admin confirmed the firm through the register's contact details. */
  approveFirm(actor: AuthUser, id: string): Promise<void> {
    return this.moveFirm(actor, id, ["pending"], "approved", {
      data: {
        approvedAt: new Date(),
        registerConfirmedAt: new Date(),
        registerConfirmedById: actor.id,
        rejectionReason: null,
      },
      check: async (tx) => {
        const firm = await tx.firm.findUniqueOrThrow({ where: { id } });
        if (!firm.sraAuthorised) {
          throw new UnprocessableEntityException(
            "The SRA register does not show this firm as authorised",
          );
        }
        const insurance = await tx.document.findFirst({
          where: { firmId: id, type: "insurance", lawyerId: null, ...liveDocument },
          orderBy: { createdAt: "desc" },
        });
        if (!insurance) {
          throw new UnprocessableEntityException(
            "The firm has no insurance document that is in date",
          );
        }
        // Approving the firm approves the insurance the admin has just looked at.
        await tx.document.updateMany({
          where: { id: insurance.id, status: "pending" },
          data: { status: "approved", reviewedAt: new Date(), reviewedById: actor.id },
        });
      },
      subject: (name) => `${name} is approved`,
      lines: [
        "Good news: your firm is verified.",
        "",
        "Your firm's page goes live once it has at least one service and one approved lawyer.",
        this.notify.link("/portal"),
      ],
    });
  }

  rejectFirm(actor: AuthUser, id: string, reason: string): Promise<void> {
    return this.moveFirm(actor, id, ["pending"], "rejected", {
      data: { rejectionReason: reason },
      reason,
      subject: (name) => `${name} was not approved`,
      lines: [
        "We could not approve your firm yet.",
        `Reason: ${reason}`,
        "",
        "You can fix this and send the firm for review again:",
        this.notify.link("/portal/onboarding"),
      ],
    });
  }

  suspendFirm(actor: AuthUser, id: string, reason: string): Promise<void> {
    return this.moveFirm(actor, id, ["approved"], "suspended", {
      data: { suspendedReason: reason },
      reason,
      subject: (name) => `${name} is suspended`,
      lines: [
        "Your firm is suspended: it is hidden, its lawyers cannot go online and it cannot take new bookings. Existing bookings stay.",
        `Reason: ${reason}`,
        this.notify.link("/portal"),
      ],
    });
  }

  unsuspendFirm(actor: AuthUser, id: string): Promise<void> {
    return this.moveFirm(actor, id, ["suspended"], "approved", {
      data: { suspendedReason: null, autoSuspension: null },
      subject: (name) => `${name} is live again`,
      lines: ["The suspension on your firm has been lifted.", this.notify.link("/portal")],
    });
  }

  async lawyers(q: AdminLawyerQuery): Promise<Page<AdminLawyerRowDto>> {
    const where: Prisma.LawyerProfileWhereInput = {
      member: { removedAt: null },
      ...(q.status ? { status: q.status } : {}),
      ...(q.q
        ? {
            OR: [
              { member: { user: { name: { contains: q.q, mode: "insensitive" } } } },
              { member: { user: { email: { contains: q.q, mode: "insensitive" } } } },
              { regulatorNumber: { contains: q.q, mode: "insensitive" } },
              { firm: { name: { contains: q.q, mode: "insensitive" } } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.db.lawyerProfile.findMany({
        where,
        include: lawyerRowInclude,
        orderBy: { createdAt: "desc" },
        skip: (q.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.db.lawyerProfile.count({ where }),
    ]);
    return { items: rows.map(toLawyerRow), total, page: q.page, pageSize: PAGE_SIZE };
  }

  async lawyer(id: string): Promise<AdminLawyerDto> {
    const lawyer = await this.db.lawyerProfile.findUnique({
      where: { id },
      include: {
        ...lawyerRowInclude,
        areas: { select: { area: { select: { name: true } } } },
        documents: { include: documentInclude, orderBy: { createdAt: "desc" }, take: 50 },
      },
    });
    if (!lawyer) throw new NotFoundException("Lawyer not found");
    return {
      ...toLawyerRow(lawyer),
      languages: lawyer.languages,
      areas: lawyer.areas.map((a) => a.area.name),
      photoFileId: lawyer.photoFileId,
      rejectionReason: lawyer.rejectionReason,
      registerUrl: REGISTERS[lawyer.regulator],
      documents: lawyer.documents.map(toDocumentDto),
    };
  }

  private async moveLawyer(
    actor: AuthUser,
    id: string,
    from: LawyerStatus[],
    to: LawyerStatus,
    opts: {
      reason?: string;
      check?: (tx: Prisma.TransactionClient) => Promise<void>;
      subject: string;
      lines: string[];
    },
  ): Promise<void> {
    const lawyer = await this.db.lawyerProfile.findUnique({
      where: { id },
      include: lawyerRowInclude,
    });
    if (!lawyer) throw new NotFoundException("Lawyer not found");
    if (!from.includes(lawyer.status)) {
      throw new ConflictException(`This cannot be done while the lawyer is "${lawyer.status}"`);
    }
    await this.db.$transaction(async (tx) => {
      await opts.check?.(tx);
      await tx.lawyerProfile.update({
        where: { id },
        data: { status: to, rejectionReason: opts.reason ?? null, autoSuspension: null },
      });
      await this.audit.log(
        {
          actor,
          action: `lawyer.${to}`,
          entity: "LawyerProfile",
          entityId: id,
          firmId: lawyer.firmId,
          before: { status: lawyer.status },
          after: { status: to, ...(opts.reason ? { reason: opts.reason } : {}) },
        },
        tx,
      );
    });
    const managers = await this.notify.firmManagers(lawyer.firmId);
    await this.notify.emailAll([lawyer.member.user.email, ...managers], {
      firmId: lawyer.firmId,
      subject: `${lawyer.member.user.name}: ${opts.subject}`,
      text: opts.lines.join("\n"),
    });
  }

  approveLawyer(actor: AuthUser, id: string): Promise<void> {
    return this.moveLawyer(actor, id, ["pending"], "approved", {
      check: async (tx) => {
        const certificate = await tx.document.findFirst({
          where: { lawyerId: id, type: "practising_certificate", ...liveDocument },
          orderBy: { createdAt: "desc" },
        });
        if (!certificate) {
          throw new UnprocessableEntityException(
            "The lawyer has no practising certificate that is in date",
          );
        }
        await tx.document.updateMany({
          where: { id: certificate.id, status: "pending" },
          data: { status: "approved", reviewedAt: new Date(), reviewedById: actor.id },
        });
      },
      subject: "approved",
      lines: [
        "The lawyer's details were checked against the regulator's register and approved.",
        this.notify.link("/portal"),
      ],
    });
  }

  rejectLawyer(actor: AuthUser, id: string, reason: string): Promise<void> {
    return this.moveLawyer(actor, id, ["pending"], "rejected", {
      reason,
      subject: "not approved",
      lines: [
        "We could not approve this lawyer yet.",
        `Reason: ${reason}`,
        "",
        "The lawyer can correct their details under Settings:",
        this.notify.link("/portal/settings"),
      ],
    });
  }

  suspendLawyer(actor: AuthUser, id: string, reason: string): Promise<void> {
    return this.moveLawyer(actor, id, ["approved"], "suspended", {
      reason,
      subject: "suspended",
      lines: [
        "This lawyer is suspended: they are hidden, cannot go online and cannot take new bookings.",
        `Reason: ${reason}`,
      ],
    });
  }

  unsuspendLawyer(actor: AuthUser, id: string): Promise<void> {
    return this.moveLawyer(actor, id, ["suspended"], "approved", {
      subject: "live again",
      lines: ["The suspension on this lawyer has been lifted."],
    });
  }
}
