import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import type { StaffCreateInput, StaffDto, StaffUpdateInput } from "@gal/shared";
import { AuthService } from "../auth/auth.service.js";
import { PasswordService } from "../auth/password.service.js";
import { roleOf } from "../common/auth.guard.js";
import { AuditService } from "../common/audit.service.js";
import type { AuthUser } from "../common/decorators.js";
import { TokenService } from "../auth/token.service.js";
import { PrismaService } from "../prisma/prisma.module.js";

const select = {
  id: true,
  name: true,
  email: true,
  platformRole: true,
  createdAt: true,
  linkedFirm: { select: { id: true, name: true } },
} as const;

/** A-23: the platform admin adds staff, sets their role and their linked firm (PRD 5.13). */
@Injectable()
export class StaffService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(PasswordService) private readonly passwords: PasswordService,
    @Inject(TokenService) private readonly tokens: TokenService,
  ) {}

  async list(actor: AuthUser): Promise<StaffDto[]> {
    const rows = await this.db.user.findMany({
      where: { platformRole: { not: null }, status: "active" },
      orderBy: { name: "asc" },
      select,
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      role: roleOf({ platformRole: row.platformRole, member: null })!,
      linkedFirm: row.linkedFirm,
      isYou: row.id === actor.id,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  /** Every firm, for the linked-firm list. */
  firms(): Promise<{ id: string; name: string }[]> {
    return this.db.firm.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
  }

  /** The new member of staff sets their own password from the emailed link. */
  async create(actor: AuthUser, input: StaffCreateInput): Promise<void> {
    if (await this.db.user.findUnique({ where: { email: input.email } })) {
      throw new ConflictException("Someone already uses this email address.");
    }
    await this.checkFirm(input.linkedFirmId);
    // A random password nobody knows: the reset link is the only way in.
    const passwordHash = await this.passwords.hash(this.tokens.newOpaqueToken().token);
    await this.db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: input.name,
          email: input.email,
          passwordHash,
          platformRole: input.kind,
          linkedFirmId: input.linkedFirmId,
        },
      });
      await this.audit.log(
        {
          actor,
          action: "staff.created",
          entity: "User",
          entityId: user.id,
          after: { platformRole: input.kind, linkedFirmId: input.linkedFirmId },
        },
        tx,
      );
    });
    await this.auth.forgotPassword(input.email);
  }

  /** Nobody changes their own role or linked firm: another admin does. */
  async update(actor: AuthUser, id: string, input: StaffUpdateInput): Promise<void> {
    if (id === actor.id) {
      throw new ForbiddenException("Another admin must change your own role or linked firm.");
    }
    const user = await this.db.user.findUnique({ where: { id }, select });
    if (!user?.platformRole) throw new NotFoundException("Staff member not found");
    await this.checkFirm(input.linkedFirmId);
    await this.db.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: { platformRole: input.kind, linkedFirmId: input.linkedFirmId },
      });
      await this.audit.log(
        {
          actor,
          action: "staff.updated",
          entity: "User",
          entityId: id,
          before: { platformRole: user.platformRole, linkedFirmId: user.linkedFirm?.id ?? null },
          after: { platformRole: input.kind, linkedFirmId: input.linkedFirmId },
        },
        tx,
      );
    });
  }

  private async checkFirm(firmId: string | null): Promise<void> {
    if (!firmId) return;
    const firm = await this.db.firm.findUnique({ where: { id: firmId }, select: { id: true } });
    if (!firm) {
      throw new UnprocessableEntityException({
        message: "Some fields need fixing",
        fields: [{ field: "linkedFirmId", message: "Pick a firm from the list" }],
      });
    }
  }
}
