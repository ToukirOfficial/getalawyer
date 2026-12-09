import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  REGULATOR_SHORT,
  type FirmOfficesInput,
  type FirmProfileDto,
  type FirmProfileInput,
  ONBOARDING_STEPS,
  type OnboardingDto,
  type OnboardingStep,
} from "@gal/shared";
import { AuditService } from "../common/audit.service.js";
import type { FirmUser } from "../common/decorators.js";
import { FilesService, IMAGE_TYPES } from "../files/files.service.js";
import type { StoredFile } from "../generated/prisma/client.js";
import { LegalService } from "../legal/legal.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { QueueService } from "../queue/queue.service.js";
import { areaAllowed, toRegister } from "../rules/regulators.js";

export const startOfToday = (): Date =>
  new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);

/** PRD W1 steps 3–5: the firm fills in its profile, then the owner sends it for review. */
@Injectable()
export class OnboardingService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(FilesService) private readonly files: FilesService,
    @Inject(LegalService) private readonly legal: LegalService,
    @Inject(NotificationsService) private readonly notify: NotificationsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(QueueService) private readonly queue: QueueService,
  ) {}

  async profile(user: FirmUser): Promise<FirmProfileDto> {
    const firm = await this.db.firm.findUniqueOrThrow({
      where: { id: user.firmId },
      include: {
        offices: { orderBy: { createdAt: "asc" } },
        areas: { select: { areaId: true } },
      },
    });
    return {
      name: firm.name,
      slug: firm.slug,
      accountType: firm.accountType,
      register: toRegister(
        { ...firm, number: firm.regulatorNumber },
        firm.accountType === "individual" ? "person" : "organisation",
      ),
      status: firm.status,
      phone: firm.phone,
      about: firm.about,
      website: firm.website,
      vatNote: firm.vatNote,
      languages: firm.languages,
      logoFileId: firm.logoFileId,
      areaIds: firm.areas.map((area) => area.areaId),
      remoteOnly: firm.remoteOnly,
      offices: firm.offices.map((o) => ({
        id: o.id,
        line1: o.line1,
        line2: o.line2,
        town: o.town,
        postcode: o.postcode,
      })),
    };
  }

  async saveProfile(
    user: FirmUser,
    input: FirmProfileInput,
    logo: Express.Multer.File | undefined,
  ): Promise<FirmProfileDto> {
    const mime = logo ? this.files.check(logo, IMAGE_TYPES, "the logo") : null;
    const written: StoredFile[] = [];
    try {
      await this.db.$transaction(async (tx) => {
        let logoFileId: string | undefined;
        if (logo && mime) {
          const file = await this.files.store(tx, logo, {
            firmId: user.firmId,
            mime,
            isPublic: true,
            uploadedById: user.id,
          });
          written.push(file);
          logoFileId = file.id;
        }
        await tx.firm.update({
          where: { id: user.firmId },
          data: { ...input, ...(logoFileId ? { logoFileId } : {}) },
        });
      });
    } catch (error) {
      await this.files.discard(written);
      throw error;
    }
    return this.profile(user);
  }

  async saveOffices(user: FirmUser, input: FirmOfficesInput): Promise<FirmProfileDto> {
    const areaIds = [...new Set(input.areaIds)];
    const firm = await this.db.firm.findUniqueOrThrow({
      where: { id: user.firmId },
      select: { regulator: true, iaaLevel: true, iaaCategories: true, accountType: true },
    });
    const individual = firm.accountType === "individual";
    if (input.remoteOnly && !individual) {
      throw new UnprocessableEntityException({
        message: "Some fields need fixing",
        fields: [{ field: "offices", message: "A firm needs at least one office" }],
      });
    }
    const areas = await this.db.areaOfLaw.findMany({
      where: { id: { in: areaIds } },
      select: { immigration: true, blocked: true },
    });
    if (areas.length !== areaIds.length) {
      throw new BadRequestException("One of the areas of law cannot be chosen");
    }
    // PRD 5.10: blocked areas never; IAA firms immigration and asylum only.
    if (!areas.every((area) => areaAllowed({ ...firm, immigrationAuthorised: false }, area))) {
      throw new BadRequestException(
        firm.regulator === "iaa"
          ? "IAA-registered firms can offer immigration and asylum only"
          : "One of the areas of law cannot be chosen",
      );
    }
    await this.db.$transaction(async (tx) => {
      await tx.firm.update({
        where: { id: user.firmId },
        data: { remoteOnly: input.remoteOnly },
      });
      const existing = await tx.office.findMany({
        where: { firmId: user.firmId },
        select: { id: true },
      });
      const mine = new Set(existing.map((office) => office.id));
      const kept = new Set<string>();
      for (const { id, ...office } of input.remoteOnly ? [] : input.offices) {
        // An id from another firm is treated as a new office: it can never touch theirs.
        if (id && mine.has(id)) {
          // The map position is looked up again, in case the postcode changed.
          await tx.office.update({ where: { id }, data: { ...office, lat: null, lng: null } });
          kept.add(id);
        } else {
          await tx.office.create({ data: { ...office, firmId: user.firmId } });
        }
      }
      await tx.office.deleteMany({
        where: { firmId: user.firmId, id: { in: [...mine].filter((id) => !kept.has(id)) } },
      });
      // An individual's areas are their lawyer areas, so both lists stay the same.
      await tx.firmArea.deleteMany({ where: { firmId: user.firmId } });
      await tx.firmArea.createMany({
        data: areaIds.map((areaId) => ({ firmId: user.firmId, areaId })),
      });
      if (individual) {
        const lawyer = await tx.lawyerProfile.findFirst({
          where: { firmId: user.firmId },
          select: { id: true },
        });
        if (lawyer) {
          await tx.lawyerArea.deleteMany({ where: { lawyerId: lawyer.id } });
          await tx.lawyerArea.createMany({
            data: areaIds.map((areaId) => ({ lawyerId: lawyer.id, areaId })),
          });
        }
      }
    });
    await this.queue.add("offices.locate", { firmId: user.firmId });
    return this.profile(user);
  }

  /** Which parts of set-up are finished. The same answer drives the wizard and the admin view. */
  async steps(firmId: string): Promise<Record<OnboardingStep, boolean>> {
    const firm = await this.db.firm.findUniqueOrThrow({
      where: { id: firmId },
      select: {
        about: true,
        languages: true,
        stripePaymentMethodId: true,
        payoutsReady: true,
        accountType: true,
        remoteOnly: true,
        _count: { select: { offices: true, areas: true } },
      },
    });
    // P-39: an individual's own lawyer details are part of set-up.
    let lawyer = true;
    if (firm.accountType === "individual") {
      const profile = await this.db.lawyerProfile.findFirst({
        where: { firmId },
        select: {
          photoFileId: true,
          _count: { select: { areas: true } },
          documents: {
            where: {
              type: "practising_certificate",
              status: { in: ["pending", "approved"] },
              expiresOn: { gt: startOfToday() },
            },
            select: { id: true },
            take: 1,
          },
        },
      });
      lawyer = Boolean(
        profile?.photoFileId && profile._count.areas > 0 && profile.documents.length > 0,
      );
    }
    const insurance = await this.db.document.count({
      where: {
        firmId,
        type: "insurance",
        lawyerId: null,
        status: { in: ["pending", "approved"] },
        expiresOn: { gt: startOfToday() },
      },
    });
    return {
      lawyer,
      profile: Boolean(firm.about) && firm.languages.length > 0,
      offices: (firm._count.offices > 0 || firm.remoteOnly) && firm._count.areas > 0,
      insurance: insurance > 0,
      legal: !(await this.legal.needsAcceptance(firmId)),
      card: firm.stripePaymentMethodId !== null,
      payouts: firm.payoutsReady,
    };
  }

  async onboarding(user: FirmUser): Promise<OnboardingDto> {
    const firm = await this.db.firm.findUniqueOrThrow({
      where: { id: user.firmId },
      select: { status: true, submittedAt: true, rejectionReason: true, suspendedReason: true },
    });
    const steps = await this.steps(user.firmId);
    const complete = ONBOARDING_STEPS.every((step) => steps[step]);
    return {
      status: firm.status,
      steps,
      canSubmit: complete && (firm.status === "draft" || firm.status === "rejected"),
      submittedAt: firm.submittedAt?.toISOString() ?? null,
      rejectionReason: firm.rejectionReason,
      suspendedReason: firm.suspendedReason,
    };
  }

  /** The owner sends the firm to the verification queue. */
  async submit(user: FirmUser): Promise<OnboardingDto> {
    const state = await this.onboarding(user);
    if (state.status !== "draft" && state.status !== "rejected") {
      throw new ConflictException("The firm has already been sent for review");
    }
    if (!state.canSubmit) {
      throw new UnprocessableEntityException("Finish every step before sending for review");
    }
    const firm = await this.db.$transaction(async (tx) => {
      const updated = await tx.firm.update({
        where: { id: user.firmId },
        data: { status: "pending", submittedAt: new Date(), rejectionReason: null },
      });
      await this.audit.log(
        {
          actor: user,
          action: "firm.submitted",
          entity: "Firm",
          entityId: user.firmId,
          firmId: user.firmId,
          before: { status: state.status },
          after: { status: "pending" },
        },
        tx,
      );
      return updated;
    });
    await this.notify.emailAll(await this.notify.platformAdmins(), {
      firmId: firm.id,
      subject: `Firm ready for review: ${firm.name}`,
      text: `${firm.name} (${REGULATOR_SHORT[firm.regulator]} ${firm.regulatorNumber}) has finished set-up and is waiting in the verification queue.\n${this.notify.link("/admin/verification")}`,
    });
    return this.onboarding(user);
  }
}
