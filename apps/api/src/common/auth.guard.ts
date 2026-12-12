import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Role } from "@gal/shared";
import { ACCESS_COOKIE, TokenService } from "../auth/token.service.js";
import { ImpersonationService, VIEW_COOKIE } from "../admin/impersonation.service.js";
import { APP_CONFIG, type AppConfig } from "../config.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { LegalService } from "../legal/legal.service.js";
import {
  type AuthRequest,
  type AuthUser,
  DECLARATION_FREE,
  IS_PUBLIC,
  ROLES,
} from "./decorators.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const STAFF_ROLE = {
  admin: "platform_admin",
  support: "support",
  verifier: "platform_verifier",
} as const satisfies Record<string, Role>;

/** The parts of the API a read-only view of a firm's portal covers. */
const viewsPortal = (request: AuthRequest): boolean =>
  request.path.startsWith("/api/portal/") ||
  request.path.startsWith("/api/files/") ||
  (request.path === "/api/auth/me" && request.query.area === "portal");

/** Reads that still change something (a video room, a calendar link): closed to a view. */
const VIEW_BLOCKED = [/\/join$/, /^\/api\/portal\/calendar\/callback/];

/**
 * Runs on every request (deny by default). Checks the login, then the role.
 * Endpoints are private unless marked @Public(), and need a @Roles list.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(TokenService) private readonly tokens: TokenService,
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(ImpersonationService) private readonly views: ImpersonationService,
    @Inject(LegalService) private readonly legal: LegalService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const targets = [context.getHandler(), context.getClass()];

    // CSRF: a browser always sends Origin on writes. Only our own site may write.
    const origin = request.headers.origin;
    if (!SAFE_METHODS.has(request.method) && origin && !this.config.webOrigins.includes(origin)) {
      throw new ForbiddenException("Requests from this site are not allowed");
    }

    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const cookies = request.cookies as Record<string, string | undefined> | undefined;
    const token = await this.tokens.verifyAccessToken(cookies?.[ACCESS_COOKIE]);
    if (!token) throw new UnauthorizedException("Log in to continue");

    const user = await this.db.user.findUnique({
      where: { id: token.userId },
      select: {
        id: true,
        status: true,
        platformRole: true,
        linkedFirmId: true,
        member: {
          select: { id: true, firmId: true, role: true, removedAt: true, lawyer: true },
        },
        // The session must still be live: logging out, a password reset or reusing an old
        // refresh token revokes it, and its access tokens stop working at once.
        sessions: {
          where: { familyId: token.sessionId, revokedAt: null, expiresAt: { gt: new Date() } },
          select: { id: true },
          take: 1,
        },
      },
    });
    if (!user || user.status !== "active" || user.sessions.length === 0) {
      throw new UnauthorizedException("Log in to continue");
    }
    const role = roleOf(user);
    if (!role) throw new UnauthorizedException("Log in to continue");

    const member = user.platformRole ? null : user.member;
    let authUser: AuthUser = {
      id: user.id,
      role,
      firmId: member?.firmId ?? null,
      memberId: member?.id ?? null,
      lawyerId: member?.lawyer?.id ?? null,
      sessionId: token.sessionId,
      linkedFirmId: user.platformRole ? user.linkedFirmId : null,
    };
    const viewToken = cookies?.[VIEW_COOKIE];
    if (user.platformRole && viewToken && viewsPortal(request)) {
      authUser = (await this.asFirmOwner(authUser, viewToken)) ?? authUser;
      if (authUser.viewer) {
        if (
          !SAFE_METHODS.has(request.method) ||
          VIEW_BLOCKED.some((rule) => rule.test(request.path))
        ) {
          throw new ForbiddenException(
            "This is a read-only view of the firm's portal. Nothing can be changed from here.",
          );
        }
      }
    }
    request.user = authUser;

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, targets);
    if (!roles || !roles.includes(authUser.role)) {
      throw new ForbiddenException("You do not have access to this");
    }
    // A-25: a verifier reads and accepts the declaration before anything else.
    if (
      authUser.role === "platform_verifier" &&
      !this.reflector.getAllAndOverride<boolean>(DECLARATION_FREE, targets) &&
      (await this.legal.declarationNeeded(authUser.id))
    ) {
      throw new ForbiddenException("Read and accept the verifier declaration first.");
    }
    return true;
  }

  /** A-18: the firm's owner, as staff see them in a live read-only view. Null = no live view. */
  private async asFirmOwner(staff: AuthUser, viewToken: string): Promise<AuthUser | null> {
    const view = await this.views.active(staff.id, staff.sessionId, viewToken);
    if (!view) return null;
    const owner = await this.db.firmMember.findFirst({
      where: { firmId: view.firmId, role: "owner", removedAt: null },
      select: { id: true, userId: true, lawyer: { select: { id: true } } },
    });
    if (!owner) return null;
    return {
      id: owner.userId,
      role: "owner",
      firmId: view.firmId,
      memberId: owner.id,
      lawyerId: owner.lawyer?.id ?? null,
      sessionId: staff.sessionId,
      viewer: { staffId: staff.id, endsAt: view.endsAt },
    };
  }
}

/** A person is platform staff or a firm member, never both. A removed member has no role. */
export function roleOf(user: {
  platformRole: "admin" | "support" | "verifier" | null;
  member: { role: "owner" | "admin" | "lawyer"; removedAt: Date | null } | null;
}): Role | null {
  if (user.platformRole) return STAFF_ROLE[user.platformRole];
  if (!user.member || user.member.removedAt) return null;
  return user.member.role === "admin" ? "firm_admin" : user.member.role;
}
