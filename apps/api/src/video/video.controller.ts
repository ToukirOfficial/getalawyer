import {
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  type RawBodyRequest,
  Req,
} from "@nestjs/common";
import { SkipThrottle, Throttle } from "@nestjs/throttler";
import {
  type CallDto,
  type CallJoinDto,
  FIRM_ROLES,
  type IdParam,
  idParamSchema,
  type TokenParam,
  tokenParamSchema,
} from "@gal/shared";
import type { Request } from "express";
import { CurrentUser, type FirmUser, Public, Roles } from "../common/decorators.js";
import { VideoService } from "./video.service.js";

const TEN_MINUTES = 10 * 60_000;

@Controller()
export class VideoController {
  constructor(@Inject(VideoService) private readonly video: VideoService) {}

  /** The call page asks every few seconds, so this limit is generous. */
  @Public()
  @Throttle({ default: { limit: 400, ttl: TEN_MINUTES } })
  @Get("public/bookings/:token/call")
  clientState(@Param({ schema: tokenParamSchema }) p: TokenParam): Promise<CallDto> {
    return this.video.clientState(p.token);
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: TEN_MINUTES } })
  @HttpCode(200)
  @Post("public/bookings/:token/call/join")
  clientJoin(@Param({ schema: tokenParamSchema }) p: TokenParam): Promise<CallJoinDto> {
    return this.video.clientJoin(p.token);
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: TEN_MINUTES } })
  @HttpCode(204)
  @Post("public/bookings/:token/call/leave")
  clientLeave(@Param({ schema: tokenParamSchema }) p: TokenParam): Promise<void> {
    return this.video.clientLeave(p.token);
  }

  @Roles(...FIRM_ROLES)
  @Get("portal/bookings/:id/call")
  lawyerState(
    @CurrentUser() user: FirmUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<CallDto> {
    return this.video.lawyerState(user, p.id);
  }

  @Roles(...FIRM_ROLES)
  @HttpCode(200)
  @Post("portal/bookings/:id/call/join")
  lawyerJoin(
    @CurrentUser() user: FirmUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<CallJoinDto> {
    return this.video.lawyerJoin(user, p.id);
  }

  @Roles(...FIRM_ROLES)
  @HttpCode(204)
  @Post("portal/bookings/:id/call/leave")
  lawyerLeave(
    @CurrentUser() user: FirmUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<void> {
    return this.video.lawyerLeave(user, p.id);
  }

  /** Daily calls this. Open to the internet, so the signature is the only way in. */
  @Public()
  @SkipThrottle()
  @HttpCode(200)
  @Post("webhooks/daily")
  async dailyWebhook(
    @Req() request: RawBodyRequest<Request>,
    @Headers("x-webhook-signature") signature: string | undefined,
    @Headers("x-webhook-timestamp") timestamp: string | undefined,
  ): Promise<{ received: true }> {
    await this.video.webhook(request.rawBody, signature, timestamp);
    return { received: true };
  }
}
