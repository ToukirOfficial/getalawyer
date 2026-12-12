import {
  ConflictException,
  Inject,
  Injectable,
  UnprocessableEntityException,
} from "@nestjs/common";
import { type FirmSignupInput, REGULATOR_SHORT } from "@gal/shared";
import { AuthService, type SessionTokens } from "../auth/auth.service.js";
import { PasswordService } from "../auth/password.service.js";
import { AuditService } from "../common/audit.service.js";
import { slugify } from "../common/slug.js";
import { LegalService } from "../legal/legal.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { SraService } from "../sra/sra.service.js";

function fieldError(field: string, message: string): UnprocessableEntityException {
  return new UnprocessableEntityException({
    message: "Some fields need fixing",
    fields: [{ field, message }],
  });
}

@Injectable()
export class FirmsService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(SraService) private readonly sra: SraService,
    @Inject(PasswordService) private readonly passwords: PasswordService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(NotificationsService) private readonly notify: NotificationsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(LegalService) private readonly legal: LegalService,
  ) {}

  /**
   * PRD W1 and W1b, steps 1–2: check the number on the register where we can (SRA), then create
   * the firm with its owner. An individual account is a firm of one: the owner is also its lawyer.
   */
  async signUp(input: FirmSignupInput, ip: string): Promise<SessionTokens> {
    const individual = input.accountType === "individual";
    const number = input.regulatorNumber;
    const firmLookup =
      input.regulator === "sra" && !individual ? await this.checkSraFirm(number) : null;
    const personLookup =
      input.regulator === "sra" && individual ? await this.checkSraFreelancer(number) : null;
    if (
      await this.db.firm.findUnique({
        where: {
          regulator_regulatorNumber: { regulator: input.regulator, regulatorNumber: number },
        },
        select: { id: true },
      })
    ) {
      throw new ConflictException(
        individual
          ? "An account with this number already exists. Log in instead."
          : "This firm already has an account. Ask the firm's owner to invite you.",
      );
    }
    if (await this.db.user.findUnique({ where: { email: input.email } })) {
      throw new ConflictException("An account with this email already exists. Log in instead.");
    }

    const name = individual ? input.ownerName : (input.firmName ?? input.ownerName);
    const passwordHash = await this.passwords.hash(input.password);
    const slug = await this.freeSlug(name);
    const accepted = [
      { documentKey: "firm_terms", version: await this.legal.currentVersion("firm_terms") },
      { documentKey: "privacy", version: await this.legal.currentVersion("privacy") },
    ];
    const iaa = input.regulator === "iaa";
    const { session, firmId } = await this.db.$transaction(async (tx) => {
      const firm = await tx.firm.create({
        data: {
          name,
          slug,
          accountType: input.accountType,
          regulator: input.regulator,
          regulatorNumber: number,
          iaaLevel: iaa ? (input.iaaLevel ?? null) : null,
          iaaCategories: iaa ? (input.iaaCategories ?? []) : [],
          phone: input.phone,
          ...(firmLookup
            ? {
                sraName: firmLookup.name,
                sraAuthorised: firmLookup.authorised,
                sraData: { offices: firmLookup.offices },
                sraCheckedAt: new Date(),
              }
            : {}),
        },
      });
      const user = await tx.user.create({
        data: { email: input.email, passwordHash, name: input.ownerName, phone: input.phone },
      });
      const member = await tx.firmMember.create({
        data: { firmId: firm.id, userId: user.id, role: "owner" },
      });
      if (individual) {
        // One login as owner and lawyer (P-39). Photo, areas and certificate come in onboarding.
        await tx.lawyerProfile.create({
          data: {
            firmId: firm.id,
            memberId: member.id,
            regulator: input.regulator,
            regulatorNumber: number,
            publicAccess: input.regulator === "bsb" && input.publicAccess === true,
            languages: [],
            worksForUsAt: new Date(),
            worksForUsById: user.id,
            ...(personLookup
              ? {
                  registerName: personLookup.name,
                  registerData: { ...personLookup },
                  registerCheckedAt: new Date(),
                }
              : {}),
          },
        });
      }
      await tx.consent.createMany({
        data: accepted.map((consent) => ({
          ...consent,
          userId: user.id,
          firmId: firm.id,
          ip,
        })),
      });
      await this.audit.log(
        {
          actor: { id: user.id, role: "owner" },
          action: "firm.signed_up",
          entity: "Firm",
          entityId: firm.id,
          firmId: firm.id,
          after: {
            status: "draft",
            accountType: input.accountType,
            regulator: input.regulator,
            regulatorNumber: number,
          },
        },
        tx,
      );
      return { session: await this.auth.startSession(user.id, "portal", tx), firmId: firm.id };
    });

    const regulator = REGULATOR_SHORT[input.regulator];
    await this.notify.email({
      to: input.email,
      firmId,
      subject: "Welcome to Get A Lawyer",
      text: [
        `Hello ${input.ownerName},`,
        "",
        individual
          ? "Your account is ready. Nothing is charged up front: you pay a fee only when we bring you a new client."
          : `${name} now has an account. Nothing is charged up front: you pay a fee only when we bring you a new client.`,
        "",
        individual
          ? `Next: finish your profile, upload your insurance and practising certificate, set up payouts and book a short video check. We then confirm you with the contact details on the ${regulator} register.`
          : `Next: finish your firm's profile, upload your insurance and set up payouts. We then confirm the firm with the contact details on the ${regulator} register.`,
        this.notify.link("/portal"),
      ].join("\n"),
    });
    const admins = await this.db.user.findMany({
      where: { platformRole: "admin", status: "active" },
      select: { email: true },
    });
    for (const admin of admins) {
      await this.notify.email({
        to: admin.email,
        firmId,
        subject: `New ${individual ? "individual lawyer" : "firm"} signed up: ${name}`,
        text: `${name} (${regulator} ${number}) has signed up and is completing its profile.\n${this.notify.link("/admin")}`,
      });
    }
    return session;
  }

  /** SRA firms: the number must be on the register and authorised (W1 step 2). */
  private async checkSraFirm(number: string) {
    const found = await this.sra.lookup(number);
    if (!found) {
      throw fieldError(
        "regulatorNumber",
        "We could not find this SRA number on the register. Check the number and try again.",
      );
    }
    if (!found.authorised) {
      throw fieldError(
        "regulatorNumber",
        "The SRA register does not show this firm as authorised, so it cannot join.",
      );
    }
    return found;
  }

  /** SRA individuals: a practising, SRA-regulated freelance solicitor only (W1b step 2). */
  private async checkSraFreelancer(number: string) {
    const found = await this.sra.lookupSolicitor(number);
    if (!found) {
      throw fieldError(
        "regulatorNumber",
        "We could not find this SRA ID on the register. Check the number and try again.",
      );
    }
    if (!found.practising) {
      throw fieldError(
        "regulatorNumber",
        "The SRA register does not show you as practising, so you cannot join yet.",
      );
    }
    if (!found.freelance) {
      throw fieldError(
        "regulatorNumber",
        "Individual accounts are for freelance solicitors. If you work for a firm, ask it to invite you.",
      );
    }
    return found;
  }

  private async freeSlug(name: string): Promise<string> {
    const base = slugify(name);
    for (let n = 1; n < 50; n++) {
      const slug = n === 1 ? base : `${base}-${n}`;
      if (!(await this.db.firm.findUnique({ where: { slug }, select: { id: true } }))) return slug;
    }
    return `${base}-${Date.now().toString(36)}`;
  }
}
