import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Req,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import {
  type CheckoutDto,
  FIRM_ROLES,
  type IdParam,
  idParamSchema,
  type IncomingRequestDto,
  type LawyerCardDto,
  type PresenceDto,
  type PresenceInput,
  presenceSchema,
  type PushEndpointInput,
  pushEndpointSchema,
  type PushStateDto,
  type PushSubscriptionInput,
  pushSubscriptionSchema,
  type TalkNowInput,
  type TalkNowOptionsDto,
  talkNowSchema,
} from "@gal/shared";
import type { Request } from "express";
import { CurrentUser, type FirmUser, Public, Roles } from "../common/decorators.js";
import { TurnstileService } from "../common/turnstile.service.js";
import { PushService } from "../push/push.service.js";
import { TalkNowService } from "./talk-now.service.js";

const TEN_MINUTES = 10 * 60_000;

@Controller()
export class TalkNowController {
  constructor(
    @Inject(TalkNowService) private readonly talkNow: TalkNowService,
    @Inject(PushService) private readonly push: PushService,
    @Inject(TurnstileService) private readonly turnstile: TurnstileService,
  ) {}

  // ── Client ────────────────────────────────────────────────────────────────────────────────

  @Public()
  @Get("public/talk-now/online")
  online(): Promise<LawyerCardDto[]> {
    return this.talkNow.online();
  }

  @Public()
  @Get("public/lawyers/:id/talk-now")
  options(@Param({ schema: idParamSchema }) p: IdParam): Promise<TalkNowOptionsDto> {
    return this.talkNow.options(p.id);
  }

  /** Keeps the lawyer and starts the card hold. Clients have no account, so this is public. */
  @Public()
  @Throttle({ default: { limit: 10, ttl: TEN_MINUTES } })
  @Post("public/lawyers/:id/talk-now")
  async start(
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: talkNowSchema }) body: TalkNowInput,
    @Req() request: Request,
  ): Promise<CheckoutDto> {
    // A filled honeypot is a bot.
    if (body.website) throw new BadRequestException("Please try again.");
    await this.turnstile.verify(body.turnstileToken, request.ip);
    return this.talkNow.start(p.id, body, request.ip ?? "unknown");
  }

  // ── Lawyer ────────────────────────────────────────────────────────────────────────────────

  @Roles(...FIRM_ROLES)
  @Get("portal/presence")
  presence(@CurrentUser() user: FirmUser): Promise<PresenceDto> {
    return this.talkNow.presenceOf(user);
  }

  @Roles(...FIRM_ROLES)
  @Put("portal/presence")
  setPresence(
    @CurrentUser() user: FirmUser,
    @Body({ schema: presenceSchema }) body: PresenceInput,
  ): Promise<PresenceDto> {
    return this.talkNow.setPresence(user, body.online);
  }

  /** The open app says it is still there (also sent over the socket). */
  @Roles(...FIRM_ROLES)
  @HttpCode(204)
  @Post("portal/presence/beat")
  beat(@CurrentUser() user: FirmUser): Promise<void> {
    return this.talkNow.beat(user);
  }

  @Roles(...FIRM_ROLES)
  @Get("portal/talk-now/incoming")
  async incoming(@CurrentUser() user: FirmUser): Promise<{ request: IncomingRequestDto | null }> {
    return { request: await this.talkNow.incoming(user) };
  }

  @Roles(...FIRM_ROLES)
  @HttpCode(204)
  @Post("portal/talk-now/:id/accept")
  accept(
    @CurrentUser() user: FirmUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<void> {
    return this.talkNow.accept(user, p.id);
  }

  @Roles(...FIRM_ROLES)
  @HttpCode(204)
  @Post("portal/talk-now/:id/decline")
  decline(
    @CurrentUser() user: FirmUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<void> {
    return this.talkNow.decline(user, p.id);
  }

  // ── Push alerts on this device (P-21) ─────────────────────────────────────────────────────

  @Roles(...FIRM_ROLES)
  @Get("portal/push")
  pushState(): PushStateDto {
    return this.push.state();
  }

  @Roles(...FIRM_ROLES)
  @HttpCode(204)
  @Post("portal/push/subscriptions")
  subscribe(
    @CurrentUser() user: FirmUser,
    @Body({ schema: pushSubscriptionSchema }) body: PushSubscriptionInput,
  ): Promise<void> {
    return this.push.subscribe(user.id, body);
  }

  @Roles(...FIRM_ROLES)
  @HttpCode(204)
  @Delete("portal/push/subscriptions")
  unsubscribe(
    @CurrentUser() user: FirmUser,
    @Body({ schema: pushEndpointSchema }) body: PushEndpointInput,
  ): Promise<void> {
    return this.push.unsubscribe(user.id, body.endpoint);
  }
}
