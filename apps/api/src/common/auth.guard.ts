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
import { APP_CONFIG, type AppConfig } from "../config.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { type AuthRequest, type AuthUser, IS_PUBLIC, ROLES } from "./decorators.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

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
    const authUser: AuthUser = {
      id: user.id,
      role,
      firmId: member?.firmId ?? null,
      memberId: member?.id ?? null,
      lawyerId: member?.lawyer?.id ?? null,
      sessionId: token.sessionId,
    };
    request.user = authUser;

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, targets);
    if (!roles || !roles.includes(role)) {
      throw new ForbiddenException("You do not have access to this");
    }
    return true;
  }
}

/** A person is platform staff or a firm member, never both. A removed member has no role. */
export function roleOf(user: {
  platformRole: "admin" | "support" | null;
  member: { role: "owner" | "admin" | "lawyer"; removedAt: Date | null } | null;
}): Role | null {
  if (user.platformRole) return user.platformRole === "admin" ? "platform_admin" : "support";
  if (!user.member || user.member.removedAt) return null;
  return user.member.role === "admin" ? "firm_admin" : user.member.role;
}
