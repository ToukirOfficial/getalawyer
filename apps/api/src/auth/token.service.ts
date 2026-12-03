import { createHash, randomBytes } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import type { Response } from "express";
import { jwtVerify, SignJWT } from "jose";
import { APP_CONFIG, type AppConfig } from "../config.js";

export const ACCESS_COOKIE = "gal_access";
export const REFRESH_COOKIE = "gal_refresh";
const ISSUER = "getalawyer";

@Injectable()
export class TokenService {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  signAccessToken(userId: string, sessionId: string): Promise<string> {
    return new SignJWT({ sid: sessionId })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuer(ISSUER)
      .setIssuedAt()
      .setExpirationTime(`${this.config.accessTokenSeconds}s`)
      .sign(this.config.jwtSecret);
  }

  async verifyAccessToken(
    token: string | undefined,
  ): Promise<{ userId: string; sessionId: string } | null> {
    if (!token) return null;
    try {
      const { payload } = await jwtVerify(token, this.config.jwtSecret, {
        issuer: ISSUER,
        algorithms: ["HS256"],
      });
      if (!payload.sub || typeof payload.sid !== "string") return null;
      return { userId: payload.sub, sessionId: payload.sid };
    } catch {
      return null;
    }
  }

  /** A new random token. Only its hash is ever stored. */
  newOpaqueToken(): { token: string; hash: string } {
    const token = randomBytes(32).toString("base64url");
    return { token, hash: this.hash(token) };
  }

  hash(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }

  refreshExpiry(): Date {
    return new Date(Date.now() + this.config.refreshTokenDays * 86_400_000);
  }

  setAuthCookies(response: Response, accessToken: string, refreshToken: string): void {
    const base = { secure: this.config.isProduction, sameSite: "lax" as const, httpOnly: true };
    response.cookie(ACCESS_COOKIE, accessToken, {
      ...base,
      path: "/api",
      maxAge: this.config.accessTokenSeconds * 1000,
    });
    // The refresh token is only ever sent to the auth routes.
    response.cookie(REFRESH_COOKIE, refreshToken, {
      ...base,
      path: "/api/auth",
      maxAge: this.config.refreshTokenDays * 86_400_000,
    });
  }

  clearAuthCookies(response: Response): void {
    const base = { secure: this.config.isProduction, sameSite: "lax" as const, httpOnly: true };
    response.clearCookie(ACCESS_COOKIE, { ...base, path: "/api" });
    response.clearCookie(REFRESH_COOKIE, { ...base, path: "/api/auth" });
  }
}
