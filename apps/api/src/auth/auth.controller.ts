import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import {
  type ForgotPasswordInput,
  forgotPasswordSchema,
  type LoginInput,
  type LoginResponse,
  loginSchema,
  type MeDto,
  type ResetPasswordInput,
  resetPasswordSchema,
  ROLES,
} from "@gal/shared";
import type { Request, Response } from "express";
import {
  type AuthUser,
  CurrentUser,
  Public,
  Roles,
  DeclarationFree,
} from "../common/decorators.js";
import { TurnstileService } from "../common/turnstile.service.js";
import { AuthService } from "./auth.service.js";
import { REFRESH_COOKIE, TokenService } from "./token.service.js";

const minute = 60_000;

function refreshCookie(request: Request): string | undefined {
  return (request.cookies as Record<string, string | undefined> | undefined)?.[REFRESH_COOKIE];
}

@Controller("auth")
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(TokenService) private readonly tokens: TokenService,
    @Inject(TurnstileService) private readonly turnstile: TurnstileService,
  ) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: minute } })
  @HttpCode(200)
  @Post("login")
  async login(
    @Body({ schema: loginSchema }) body: LoginInput,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResponse> {
    const session = await this.auth.login(body.email, body.password);
    this.tokens.setAuthCookies(response, session.accessToken, session.refreshToken);
    return { area: session.area };
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: minute } })
  @HttpCode(200)
  @Post("refresh")
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResponse> {
    try {
      const session = await this.auth.refresh(refreshCookie(request));
      this.tokens.setAuthCookies(response, session.accessToken, session.refreshToken);
      return { area: session.area };
    } catch (error) {
      this.tokens.clearAuthCookies(response);
      throw error;
    }
  }

  @Public()
  @HttpCode(204)
  @Post("logout")
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(refreshCookie(request));
    this.tokens.clearAuthCookies(response);
  }

  @Public()
  @Throttle({ default: { limit: 3, ttl: 10 * minute } })
  @HttpCode(204)
  @Post("forgot")
  async forgot(
    @Body({ schema: forgotPasswordSchema }) body: ForgotPasswordInput,
    @Req() request: Request,
  ): Promise<void> {
    if (body.website) return;
    await this.turnstile.verify(body.turnstileToken, request.ip);
    await this.auth.forgotPassword(body.email);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 10 * minute } })
  @HttpCode(204)
  @Post("reset")
  async reset(@Body({ schema: resetPasswordSchema }) body: ResetPasswordInput): Promise<void> {
    await this.auth.resetPassword(body.token, body.password);
  }

  @Roles(...ROLES)
  @DeclarationFree()
  @Get("me")
  me(@CurrentUser() user: AuthUser): Promise<MeDto> {
    return this.auth.me(user);
  }
}
