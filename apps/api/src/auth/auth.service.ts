import { randomUUID } from "node:crypto";
import { BadRequestException, Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import type { MeDto } from "@gal/shared";
import { roleOf } from "../common/auth.guard.js";
import type { AuthUser } from "../common/decorators.js";
import { APP_CONFIG, type AppConfig } from "../config.js";
import type { Prisma } from "../generated/prisma/client.js";
import { LegalService } from "../legal/legal.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { PasswordService } from "./password.service.js";
import { TokenService } from "./token.service.js";

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
  area: "portal" | "admin";
}

const WRONG_LOGIN = "The email or password is not right";
/** Two tabs can refresh at the same moment; the slower one is not treated as a stolen token. */
const REFRESH_GRACE_MS = 10_000;

@Injectable()
export class AuthService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(PasswordService) private readonly passwords: PasswordService,
    @Inject(TokenService) private readonly tokens: TokenService,
    @Inject(NotificationsService) private readonly notify: NotificationsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(LegalService) private readonly legal: LegalService,
  ) {}

  async login(email: string, password: string): Promise<SessionTokens> {
    const user = await this.db.user.findUnique({
      where: { email },
      include: { member: { select: { role: true, removedAt: true } } },
    });
    if (!user) {
      await this.passwords.verifyAgainstNothing(password);
      throw new UnauthorizedException(WRONG_LOGIN);
    }
    const ok = await this.passwords.verify(user.passwordHash, password);
    if (!ok || user.status !== "active" || !roleOf(user)) {
      throw new UnauthorizedException(WRONG_LOGIN);
    }
    return this.startSession(user.id, user.platformRole ? "admin" : "portal");
  }

  /** A new login: a new session family with its first refresh token. */
  async startSession(
    userId: string,
    area: "portal" | "admin",
    tx: Prisma.TransactionClient = this.db,
  ): Promise<SessionTokens> {
    const familyId = randomUUID();
    const refresh = this.tokens.newOpaqueToken();
    await tx.session.create({
      data: { userId, familyId, tokenHash: refresh.hash, expiresAt: this.tokens.refreshExpiry() },
    });
    return {
      accessToken: await this.tokens.signAccessToken(userId, familyId),
      refreshToken: refresh.token,
      area,
    };
  }

  /** Swaps a refresh token for a new pair. An old token used again ends the whole login. */
  async refresh(refreshToken: string | undefined): Promise<SessionTokens> {
    const fail = new UnauthorizedException("Log in to continue");
    if (!refreshToken) throw fail;
    const session = await this.db.session.findUnique({
      where: { tokenHash: this.tokens.hash(refreshToken) },
      include: { user: { include: { member: { select: { role: true, removedAt: true } } } } },
    });
    if (!session) throw fail;
    if (session.revokedAt || session.expiresAt <= new Date()) throw fail;
    if (session.replacedAt) {
      if (Date.now() - session.replacedAt.getTime() > REFRESH_GRACE_MS) {
        await this.revokeFamily(session.familyId);
      }
      throw fail;
    }
    if (session.user.status !== "active" || !roleOf(session.user)) {
      await this.revokeFamily(session.familyId);
      throw fail;
    }

    const next = this.tokens.newOpaqueToken();
    const swapped = await this.db.$transaction(async (tx) => {
      // Only one request wins the swap.
      const marked = await tx.session.updateMany({
        where: { id: session.id, replacedAt: null, revokedAt: null },
        data: { replacedAt: new Date() },
      });
      if (marked.count !== 1) return false;
      await tx.session.create({
        data: {
          userId: session.userId,
          familyId: session.familyId,
          tokenHash: next.hash,
          expiresAt: this.tokens.refreshExpiry(),
        },
      });
      return true;
    });
    if (!swapped) throw fail;
    return {
      accessToken: await this.tokens.signAccessToken(session.userId, session.familyId),
      refreshToken: next.token,
      area: session.user.platformRole ? "admin" : "portal",
    };
  }

  /** Logging out ends this login everywhere its tokens are held. */
  async logout(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    const session = await this.db.session.findUnique({
      where: { tokenHash: this.tokens.hash(refreshToken) },
      select: { familyId: true },
    });
    if (session) await this.revokeFamily(session.familyId);
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.db.session.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** Always answers the same way, so nobody learns which emails have accounts. */
  async forgotPassword(email: string): Promise<void> {
    const user = await this.db.user.findUnique({ where: { email } });
    if (!user || user.status !== "active") return;
    const token = this.tokens.newOpaqueToken();
    await this.db.userToken.create({
      data: {
        userId: user.id,
        tokenHash: token.hash,
        expiresAt: new Date(Date.now() + this.config.passwordResetMinutes * 60_000),
      },
    });
    await this.notify.email({
      to: user.email,
      subject: "Reset your Get A Lawyer password",
      text: [
        `Hello ${user.name},`,
        "",
        "Use this link to choose a new password. It works once, for 60 minutes:",
        this.notify.link(`/portal/reset/${token.token}`),
        "",
        "If you did not ask for this, you can ignore this email.",
      ].join("\n"),
    });
  }

  async resetPassword(token: string, password: string): Promise<void> {
    const row = await this.db.userToken.findUnique({
      where: { tokenHash: this.tokens.hash(token) },
    });
    if (!row || row.usedAt || row.expiresAt <= new Date()) {
      throw new BadRequestException("This link has expired. Ask for a new one.");
    }
    const passwordHash = await this.passwords.hash(password);
    await this.db.$transaction([
      this.db.user.update({ where: { id: row.userId }, data: { passwordHash } }),
      // Every other reset link and every login for this person stops working.
      this.db.userToken.updateMany({
        where: { userId: row.userId, usedAt: null },
        data: { usedAt: new Date() },
      }),
      this.db.session.updateMany({
        where: { userId: row.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
  }

  async me(user: AuthUser): Promise<MeDto> {
    const row = await this.db.user.findUniqueOrThrow({
      where: { id: user.id },
      select: {
        id: true,
        name: true,
        email: true,
        platformRole: true,
        linkedFirm: { select: { id: true, name: true } },
        member: {
          select: {
            firm: {
              select: {
                id: true,
                name: true,
                slug: true,
                status: true,
                accountType: true,
                regulator: true,
              },
            },
            lawyer: { select: { id: true, status: true } },
          },
        },
      },
    });
    const isFirm = user.firmId !== null;
    const firm = isFirm ? (row.member?.firm ?? null) : null;
    // A firm still setting up accepts the documents as an onboarding step instead.
    const pastSetUp = firm !== null && firm.status !== "draft" && firm.status !== "rejected";
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      role: user.role,
      area: isFirm ? "portal" : "admin",
      firm: firm && {
        ...firm,
        needsLegal: pastSetUp && (await this.legal.needsAcceptance(firm.id)),
      },
      lawyer: isFirm ? (row.member?.lawyer ?? null) : null,
      viewing: user.viewer
        ? {
            staffName: (
              await this.db.user.findUniqueOrThrow({
                where: { id: user.viewer.staffId },
                select: { name: true },
              })
            ).name,
            endsAt: user.viewer.endsAt.toISOString(),
          }
        : null,
      staff:
        row.platformRole && !user.viewer
          ? {
              linkedFirm: row.linkedFirm,
              declarationNeeded:
                row.platformRole === "verifier" && (await this.legal.declarationNeeded(row.id)),
            }
          : null,
    };
  }
}
