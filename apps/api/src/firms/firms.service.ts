import {
  ConflictException,
  Inject,
  Injectable,
  UnprocessableEntityException,
} from "@nestjs/common";
import type { FirmSignupInput } from "@gal/shared";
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

  /** PRD W1 steps 1–2: check the SRA number, then create the firm with its owner. */
  async signUp(input: FirmSignupInput, ip: string): Promise<SessionTokens> {
    const found = await this.sra.lookup(input.sraNumber);
    if (!found) {
      throw fieldError(
        "sraNumber",
        "We could not find this SRA number on the register. Check the number and try again.",
      );
    }
    if (!found.authorised) {
      throw fieldError(
        "sraNumber",
        "The SRA register does not show this firm as authorised, so it cannot join.",
      );
    }
    if (await this.db.firm.findUnique({ where: { sraNumber: input.sraNumber } })) {
      throw new ConflictException(
        "This firm already has an account. Ask the firm's owner to invite you.",
      );
    }
    if (await this.db.user.findUnique({ where: { email: input.email } })) {
      throw new ConflictException("An account with this email already exists. Log in instead.");
    }

    const passwordHash = await this.passwords.hash(input.password);
    const slug = await this.freeSlug(input.firmName);
    const accepted = [
      { documentKey: "firm_terms", version: await this.legal.currentVersion("firm_terms") },
      { documentKey: "privacy", version: await this.legal.currentVersion("privacy") },
    ];
    const { session, firmId } = await this.db.$transaction(async (tx) => {
      const firm = await tx.firm.create({
        data: {
          name: input.firmName,
          slug,
          sraNumber: input.sraNumber,
          phone: input.phone,
          sraName: found.name,
          sraAuthorised: found.authorised,
          sraData: { offices: found.offices },
          sraCheckedAt: new Date(),
        },
      });
      const user = await tx.user.create({
        data: { email: input.email, passwordHash, name: input.ownerName, phone: input.phone },
      });
      await tx.firmMember.create({ data: { firmId: firm.id, userId: user.id, role: "owner" } });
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
          after: { status: "draft", sraNumber: firm.sraNumber },
        },
        tx,
      );
      return { session: await this.auth.startSession(user.id, "portal", tx), firmId: firm.id };
    });

    await this.notify.email({
      to: input.email,
      firmId,
      subject: "Welcome to Get A Lawyer",
      text: [
        `Hello ${input.ownerName},`,
        "",
        `${input.firmName} now has an account. Nothing is charged up front: you pay a fee only when we bring you a new client.`,
        "",
        "Next: finish your firm's profile, upload your insurance and set up payouts. We then confirm the firm with the contact details on the SRA register.",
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
        subject: `New firm signed up: ${input.firmName}`,
        text: `${input.firmName} (SRA ${input.sraNumber}) has signed up and is completing its profile.\n${this.notify.link("/admin")}`,
      });
    }
    return session;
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
