import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { ImpersonationDto } from "@gal/shared";
import type { Response } from "express";
import { TokenService } from "../auth/token.service.js";
import { AuditService } from "../common/audit.service.js";
import type { AuthUser } from "../common/decorators.js";
import { APP_CONFIG, type AppConfig } from "../config.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { assertNotLinked } from "../common/conflicts.js";

export const VIEW_COOKIE = "gal_view";
const VIEW_MINUTES = 30;

/** A live read-only view, as the guard needs it. */
export interface ActiveView {
  firmId: string;
  endsAt: Date;
}

/**
 * A-18: platform staff look at a firm's portal as its owner sees it, to help them. Read-only,
 * 30 minutes, tied to the staff member's own login, and written to the audit log.
 */
@Injectable()
export class ImpersonationService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(TokenService) private readonly tokens: TokenService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async start(staff: AuthUser, firmId: string, response: Response): Promise<ImpersonationDto> {
    const firm = await this.db.firm.findUnique({
      where: { id: firmId },
      select: {
        id: true,
        name: true,
        members: { where: { role: "owner", removedAt: null }, select: { id: true } },
      },
    });
    if (!firm) throw new NotFoundException("Firm not found");
    // A-18: never a staff member's own linked firm.
    assertNotLinked(staff, firm.id);
    if (firm.members.length === 0) throw new ConflictException("This firm has no owner to view as");
    const { token, hash } = this.tokens.newOpaqueToken();
    const expiresAt = new Date(Date.now() + VIEW_MINUTES * 60_000);
    await this.db.$transaction(async (tx) => {
      // One view at a time per staff member.
      await tx.impersonation.updateMany({
        where: { staffId: staff.id, endedAt: null },
        data: { endedAt: new Date() },
      });
      await tx.impersonation.create({
        data: { staffId: staff.id, sessionId: staff.sessionId, firmId, tokenHash: hash, expiresAt },
      });
      await this.audit.log(
        {
          actor: staff,
          action: "firm.view_started",
          entity: "Firm",
          entityId: firmId,
          firmId,
          after: { minutes: VIEW_MINUTES, readOnly: true },
        },
        tx,
      );
    });
    response.cookie(VIEW_COOKIE, token, {
      httpOnly: true,
      secure: this.config.isProduction,
      sameSite: "lax",
      path: "/api",
      maxAge: VIEW_MINUTES * 60_000,
    });
    return { firmId, firmName: firm.name, endsAt: expiresAt.toISOString() };
  }

  async end(staff: AuthUser, response: Response): Promise<void> {
    const open = await this.db.impersonation.findMany({
      where: { staffId: staff.id, endedAt: null },
      select: { id: true, firmId: true },
    });
    if (open.length > 0) {
      await this.db.impersonation.updateMany({
        where: { id: { in: open.map((row) => row.id) } },
        data: { endedAt: new Date() },
      });
      for (const row of open) {
        await this.audit.log({
          actor: staff,
          action: "firm.view_ended",
          entity: "Firm",
          entityId: row.firmId,
          firmId: row.firmId,
        });
      }
    }
    response.clearCookie(VIEW_COOKIE, {
      httpOnly: true,
      secure: this.config.isProduction,
      sameSite: "lax",
      path: "/api",
    });
  }

  /** The guard's check: the cookie must belong to this staff member and this login. */
  async active(staffId: string, sessionId: string, token: string): Promise<ActiveView | null> {
    const view = await this.db.impersonation.findUnique({
      where: { tokenHash: this.tokens.hash(token) },
      select: { staffId: true, sessionId: true, firmId: true, expiresAt: true, endedAt: true },
    });
    if (
      !view ||
      view.staffId !== staffId ||
      view.sessionId !== sessionId ||
      view.endedAt ||
      view.expiresAt <= new Date()
    ) {
      return null;
    }
    return { firmId: view.firmId, endsAt: view.expiresAt };
  }
}
