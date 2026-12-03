import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  type InviteAcceptInput,
  type InviteCreateInput,
  type InviteDto,
  type InvitePreviewDto,
  type LawyerDetailsInput,
  lawyerDetailsSchema,
  type MemberDto,
  type Role,
  type TeamDto,
} from "@gal/shared";
import { AuthService, type SessionTokens } from "../auth/auth.service.js";
import { PasswordService } from "../auth/password.service.js";
import { TokenService } from "../auth/token.service.js";
import { AuditService } from "../common/audit.service.js";
import type { FirmUser } from "../common/decorators.js";
import { APP_CONFIG, type AppConfig } from "../config.js";
import { DOCUMENT_TYPES, FilesService, IMAGE_TYPES } from "../files/files.service.js";
import type { FirmRole, Prisma, StoredFile } from "../generated/prisma/client.js";
import { LegalService } from "../legal/legal.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.module.js";

export interface LawyerFiles {
  photo?: Express.Multer.File;
  certificate?: Express.Multer.File;
}

const toRole = (role: FirmRole): Role => (role === "admin" ? "firm_admin" : role);
const toFirmRole = (role: "lawyer" | "firm_admin"): FirmRole =>
  role === "firm_admin" ? "admin" : "lawyer";

const BAD_INVITE =
  "This invite link has expired or was cancelled. Ask your firm to send a new one.";

@Injectable()
export class MembersService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(TokenService) private readonly tokens: TokenService,
    @Inject(PasswordService) private readonly passwords: PasswordService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(FilesService) private readonly files: FilesService,
    @Inject(NotificationsService) private readonly notify: NotificationsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(LegalService) private readonly legal: LegalService,
  ) {}

  async team(user: FirmUser): Promise<TeamDto> {
    const [members, invites] = await Promise.all([
      this.db.firmMember.findMany({
        where: { firmId: user.firmId, removedAt: null },
        orderBy: { createdAt: "asc" },
        include: {
          user: { select: { name: true, email: true } },
          lawyer: { include: { areas: { include: { area: { select: { name: true } } } } } },
        },
      }),
      this.db.invite.findMany({
        where: { firmId: user.firmId, acceptedAt: null, cancelledAt: null },
        orderBy: { createdAt: "desc" },
      }),
    ]);
    return {
      members: members.map((m): MemberDto => ({
        id: m.id,
        name: m.user.name,
        email: m.user.email,
        role: toRole(m.role),
        isYou: m.id === user.memberId,
        lawyer: m.lawyer
          ? {
              id: m.lawyer.id,
              status: m.lawyer.status,
              regulator: m.lawyer.regulator,
              regulatorNumber: m.lawyer.regulatorNumber,
              languages: m.lawyer.languages,
              areas: m.lawyer.areas.map((a) => a.area.name).sort(),
            }
          : null,
        joinedAt: m.createdAt.toISOString(),
      })),
      invites: invites.map((i): InviteDto => ({
        id: i.id,
        name: i.name,
        email: i.email,
        role: toRole(i.role),
        expiresAt: i.expiresAt.toISOString(),
        expired: i.expiresAt <= new Date(),
      })),
    };
  }

  /** PRD W2 step 1: an email with a link that works for 7 days. */
  async invite(user: FirmUser, input: InviteCreateInput): Promise<void> {
    if (await this.db.user.findUnique({ where: { email: input.email }, select: { id: true } })) {
      throw new ConflictException("This email already has a Get A Lawyer login.");
    }
    const firm = await this.db.firm.findUniqueOrThrow({ where: { id: user.firmId } });
    const token = this.tokens.newOpaqueToken();
    await this.db.$transaction([
      // One live invite per email: a new one replaces the old.
      this.db.invite.updateMany({
        where: { firmId: user.firmId, email: input.email, acceptedAt: null, cancelledAt: null },
        data: { cancelledAt: new Date() },
      }),
      this.db.invite.create({
        data: {
          firmId: user.firmId,
          name: input.name,
          email: input.email,
          role: toFirmRole(input.role),
          tokenHash: token.hash,
          expiresAt: this.inviteExpiry(),
          invitedById: user.id,
        },
      }),
    ]);
    await this.sendInvite(firm.id, firm.name, input.name, input.email, token.token);
  }

  async resendInvite(user: FirmUser, id: string): Promise<void> {
    const invite = await this.liveInvite(user, id);
    const firm = await this.db.firm.findUniqueOrThrow({ where: { id: user.firmId } });
    const token = this.tokens.newOpaqueToken();
    await this.db.invite.update({
      where: { id: invite.id },
      data: { tokenHash: token.hash, expiresAt: this.inviteExpiry() },
    });
    await this.sendInvite(firm.id, firm.name, invite.name, invite.email, token.token);
  }

  async cancelInvite(user: FirmUser, id: string): Promise<void> {
    const invite = await this.liveInvite(user, id);
    await this.db.invite.update({ where: { id: invite.id }, data: { cancelledAt: new Date() } });
  }

  private async liveInvite(user: FirmUser, id: string) {
    const invite = await this.db.invite.findFirst({
      where: { id, firmId: user.firmId, acceptedAt: null, cancelledAt: null },
    });
    if (!invite) throw new NotFoundException("Invite not found");
    return invite;
  }

  private inviteExpiry(): Date {
    return new Date(Date.now() + this.config.inviteDays * 86_400_000);
  }

  private async sendInvite(
    firmId: string,
    firmName: string,
    name: string,
    email: string,
    token: string,
  ): Promise<void> {
    await this.notify.email({
      to: email,
      firmId,
      subject: `${firmName} invited you to Get A Lawyer`,
      text: [
        `Hello ${name},`,
        "",
        `${firmName} has invited you to join it on Get A Lawyer. Use this link to set your password. It works for ${this.config.inviteDays} days:`,
        this.notify.link(`/portal/invite/${token}`),
      ].join("\n"),
    });
  }

  private async inviteByToken(token: string) {
    const invite = await this.db.invite.findUnique({
      where: { tokenHash: this.tokens.hash(token) },
      include: { firm: { select: { name: true } } },
    });
    if (!invite || invite.acceptedAt || invite.cancelledAt || invite.expiresAt <= new Date()) {
      throw new NotFoundException(BAD_INVITE);
    }
    return invite;
  }

  async invitePreview(token: string): Promise<InvitePreviewDto> {
    const invite = await this.inviteByToken(token);
    return {
      firmName: invite.firm.name,
      name: invite.name,
      email: invite.email,
      role: toRole(invite.role),
    };
  }

  /** PRD W2 step 2: the invited person sets a password; a lawyer adds their details and files. */
  async acceptInvite(
    token: string,
    input: InviteAcceptInput,
    uploads: LawyerFiles,
    ip: string,
  ): Promise<SessionTokens> {
    const invite = await this.inviteByToken(token);
    if (await this.db.user.findUnique({ where: { email: invite.email }, select: { id: true } })) {
      throw new ConflictException("This email already has a Get A Lawyer login. Log in instead.");
    }
    const details = invite.role === "lawyer" ? this.lawyerDetails(input) : null;
    const types = details ? this.checkUploads(uploads, true) : null;
    const passwordHash = await this.passwords.hash(input.password);

    const written: StoredFile[] = [];
    try {
      return await this.db.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: { email: invite.email, passwordHash, name: invite.name },
        });
        const member = await tx.firmMember.create({
          data: { firmId: invite.firmId, userId: user.id, role: invite.role },
        });
        if (details && types) {
          await this.saveLawyer(tx, {
            firmId: invite.firmId,
            memberId: member.id,
            userId: user.id,
            details,
            uploads,
            types,
            written,
          });
        }
        const versions = {
          member_terms: await this.legal.currentVersion("terms", tx),
          privacy: await this.legal.currentVersion("privacy", tx),
        };
        await tx.consent.createMany({
          data: (["member_terms", "privacy"] as const).map((documentKey) => ({
            documentKey,
            version: versions[documentKey],
            userId: user.id,
            firmId: invite.firmId,
            ip,
          })),
        });
        await tx.invite.update({ where: { id: invite.id }, data: { acceptedAt: new Date() } });
        return this.auth.startSession(user.id, "portal", tx);
      });
    } catch (error) {
      await this.files.discard(written);
      throw error;
    }
  }

  /** The signed-in member's own lawyer profile, if any. */
  async myLawyer(user: FirmUser) {
    const lawyer = await this.db.lawyerProfile.findFirst({
      where: { memberId: user.memberId, firmId: user.firmId },
      include: {
        areas: { select: { areaId: true } },
        documents: { orderBy: { createdAt: "desc" }, take: 1 },
      },
    });
    if (!lawyer) return null;
    const certificate = lawyer.documents[0];
    return {
      id: lawyer.id,
      status: lawyer.status,
      regulator: lawyer.regulator,
      regulatorNumber: lawyer.regulatorNumber,
      languages: lawyer.languages,
      areaIds: lawyer.areas.map((a) => a.areaId),
      photoFileId: lawyer.photoFileId,
      certificateExpiry: certificate ? certificate.expiresOn.toISOString().slice(0, 10) : null,
    };
  }

  /**
   * An owner or firm admin who also gives advice (a sole practitioner) adds their own lawyer
   * details here; a lawyer updates theirs. A changed regulator number is checked again.
   */
  async saveMyLawyer(user: FirmUser, details: LawyerDetailsInput, uploads: LawyerFiles) {
    const existing = await this.db.lawyerProfile.findFirst({
      where: { memberId: user.memberId, firmId: user.firmId },
    });
    const types = this.checkUploads(uploads, !existing);
    const written: StoredFile[] = [];
    try {
      await this.db.$transaction((tx) =>
        this.saveLawyer(tx, {
          firmId: user.firmId,
          memberId: user.memberId,
          userId: user.id,
          details,
          uploads,
          types,
          written,
          existing: existing ?? undefined,
        }),
      );
    } catch (error) {
      await this.files.discard(written);
      throw error;
    }
    return this.myLawyer(user);
  }

  private lawyerDetails(input: InviteAcceptInput): LawyerDetailsInput {
    const parsed = lawyerDetailsSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(
        "Fill in your regulator, number, areas, languages and expiry date",
      );
    }
    return parsed.data;
  }

  private checkUploads(uploads: LawyerFiles, required: boolean) {
    return {
      photo:
        uploads.photo || required
          ? this.files.check(uploads.photo, IMAGE_TYPES, "your photo")
          : null,
      certificate:
        uploads.certificate || required
          ? this.files.check(uploads.certificate, DOCUMENT_TYPES, "your practising certificate")
          : null,
    };
  }

  private async saveLawyer(
    tx: Prisma.TransactionClient,
    args: {
      firmId: string;
      memberId: string;
      userId: string;
      details: LawyerDetailsInput;
      uploads: LawyerFiles;
      types: { photo: string | null; certificate: string | null };
      written: StoredFile[];
      existing?: { id: string; regulator: string; regulatorNumber: string };
    },
  ): Promise<void> {
    const { details, uploads, types, written, existing } = args;
    const areas = await tx.areaOfLaw.findMany({
      where: { id: { in: details.areaIds }, blocked: false },
      select: { id: true },
    });
    if (areas.length !== new Set(details.areaIds).size) {
      throw new BadRequestException("One of the areas of law cannot be chosen");
    }
    const store = async (file: Express.Multer.File, mime: string, isPublic: boolean) => {
      const row = await this.files.store(tx, file, {
        firmId: args.firmId,
        mime,
        isPublic,
        uploadedById: args.userId,
      });
      written.push(row);
      return row;
    };
    const photo =
      uploads.photo && types.photo ? await store(uploads.photo, types.photo, true) : null;
    const certificate =
      uploads.certificate && types.certificate
        ? await store(uploads.certificate, types.certificate, false)
        : null;

    const numberChanged =
      existing !== undefined &&
      (existing.regulator !== details.regulator ||
        existing.regulatorNumber !== details.regulatorNumber);
    const data = {
      regulator: details.regulator,
      regulatorNumber: details.regulatorNumber.toUpperCase(),
      languages: details.languages,
      ...(photo ? { photoFileId: photo.id } : {}),
    };
    const lawyer = existing
      ? await tx.lawyerProfile.update({
          where: { id: existing.id },
          // New details or a new certificate go back to admin for checking.
          data: {
            ...data,
            ...(numberChanged || certificate ? { status: "pending" as const } : {}),
          },
        })
      : await tx.lawyerProfile.create({
          data: { ...data, firmId: args.firmId, memberId: args.memberId },
        });
    await tx.lawyerArea.deleteMany({ where: { lawyerId: lawyer.id } });
    await tx.lawyerArea.createMany({
      data: areas.map((area) => ({ lawyerId: lawyer.id, areaId: area.id })),
    });
    if (certificate) {
      await tx.document.create({
        data: {
          firmId: args.firmId,
          lawyerId: lawyer.id,
          type: "practising_certificate",
          fileId: certificate.id,
          expiresOn: new Date(`${details.certificateExpiry}T00:00:00Z`),
        },
      });
    }
  }

  /** Owner only: switch a member between front desk (firm admin) and lawyer. */
  async changeRole(user: FirmUser, memberId: string, role: "lawyer" | "firm_admin"): Promise<void> {
    const member = await this.otherMember(user, memberId);
    if (role === "lawyer" && !member.lawyer) {
      throw new BadRequestException(
        "This person has no lawyer details yet. They add them under Settings first.",
      );
    }
    const next = toFirmRole(role);
    if (member.role === next) return;
    await this.db.$transaction(async (tx) => {
      await tx.firmMember.update({ where: { id: member.id }, data: { role: next } });
      await this.audit.log(
        {
          actor: user,
          action: "member.role_changed",
          entity: "FirmMember",
          entityId: member.id,
          firmId: user.firmId,
          before: { role: member.role },
          after: { role: next },
        },
        tx,
      );
    });
  }

  /** Owner only: the person can no longer log in. Their records stay with the firm. */
  async remove(user: FirmUser, memberId: string): Promise<void> {
    const member = await this.otherMember(user, memberId);
    await this.db.$transaction(async (tx) => {
      await tx.firmMember.update({ where: { id: member.id }, data: { removedAt: new Date() } });
      await tx.session.updateMany({
        where: { userId: member.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.log(
        {
          actor: user,
          action: "member.removed",
          entity: "FirmMember",
          entityId: member.id,
          firmId: user.firmId,
          before: { role: member.role },
        },
        tx,
      );
    });
  }

  /** A member of the same firm who is not the owner and not the person asking. */
  private async otherMember(user: FirmUser, memberId: string) {
    const member = await this.db.firmMember.findFirst({
      where: { id: memberId, firmId: user.firmId, removedAt: null },
      include: { lawyer: { select: { id: true } } },
    });
    if (!member) throw new NotFoundException("Team member not found");
    if (member.role === "owner") throw new ForbiddenException("The owner cannot be changed here");
    if (member.id === user.memberId) throw new ForbiddenException("You cannot change yourself");
    return member;
  }
}
