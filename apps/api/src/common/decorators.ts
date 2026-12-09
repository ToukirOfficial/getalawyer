import { createParamDecorator, type ExecutionContext, SetMetadata } from "@nestjs/common";
import type { Role } from "@gal/shared";
import type { Request } from "express";

/** The signed-in person, as every guard and service sees them. */
export interface AuthUser {
  id: string;
  role: Role;
  /** Set for firm members; every firm query is filtered by it. */
  firmId: string | null;
  memberId: string | null;
  /** The member's lawyer profile, if they have one. */
  lawyerId: string | null;
  sessionId: string;
  /** Platform staff only: the firm they own or work for; they never act on it (PRD 5.13). */
  linkedFirmId?: string | null;
  /** Set while platform staff look at a firm's portal as its owner, read-only (A-18). */
  viewer?: { staffId: string; endsAt: Date };
}

/** A firm member: `firmId` and `memberId` are always there. */
export type FirmUser = AuthUser & { firmId: string; memberId: string };

export const IS_PUBLIC = "gal:public";
export const ROLES = "gal:roles";

/** Open to anyone. Every other endpoint needs a login and a @Roles list. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Who may call this endpoint. An endpoint with no @Roles is refused (deny by default). */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

export const DECLARATION_FREE = "gal:declaration-free";
/** Open to a verifier who has not yet accepted the declaration (A-25). */
export const DeclarationFree = () => SetMetadata(DECLARATION_FREE, true);

export type AuthRequest = Request & { user?: AuthUser };

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const user = ctx.switchToHttp().getRequest<AuthRequest>().user;
  if (!user) throw new Error("CurrentUser used on a public endpoint");
  return user;
});
