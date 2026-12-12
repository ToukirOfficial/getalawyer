import { Body, Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import {
  type AreaDto,
  type FirmSignupInput,
  firmSignupSchema,
  type LoginResponse,
} from "@gal/shared";
import type { Request, Response } from "express";
import { TokenService } from "../auth/token.service.js";
import { Public } from "../common/decorators.js";
import { TurnstileService } from "../common/turnstile.service.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { FirmsService } from "./firms.service.js";

@Controller()
export class FirmsController {
  constructor(
    @Inject(FirmsService) private readonly firms: FirmsService,
    @Inject(TokenService) private readonly tokens: TokenService,
    @Inject(TurnstileService) private readonly turnstile: TurnstileService,
    @Inject(PrismaService) private readonly db: PrismaService,
  ) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 10 * 60_000 } })
  @Post("firms/signup")
  async signUp(
    @Body({ schema: firmSignupSchema }) body: FirmSignupInput,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResponse> {
    // A filled honeypot is a bot: answer as if it worked and do nothing.
    if (body.website) return { area: "portal" };
    await this.turnstile.verify(body.turnstileToken, request.ip);
    const session = await this.firms.signUp(body, request.ip ?? "unknown");
    this.tokens.setAuthCookies(response, session.accessToken, session.refreshToken);
    return { area: "portal" };
  }

  /** Areas of law a firm or lawyer can pick. Blocked areas (personal injury) are left out. */
  @Public()
  @Get("public/areas")
  areas(): Promise<AreaDto[]> {
    return this.db.areaOfLaw.findMany({
      where: { blocked: false },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, slug: true, crisis: true, immigration: true },
    });
  }
}
