import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Post,
  type RawBodyRequest,
  Req,
} from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import {
  type CardConfirmInput,
  cardConfirmSchema,
  type CardDto,
  type CardSetupDto,
  type LinkDto,
  type PayoutsDto,
} from "@gal/shared";
import type { Request } from "express";
import { z } from "zod";
import { CurrentUser, type FirmUser, Public, Roles } from "../common/decorators.js";
import { BillingService } from "./billing.service.js";

const startSchema = z.object({ returnTo: z.enum(["onboarding", "payouts"]).default("payouts") });

@Controller()
export class BillingController {
  constructor(@Inject(BillingService) private readonly billing: BillingService) {}

  @Roles("owner")
  @Get("portal/payouts")
  payouts(@CurrentUser() user: FirmUser): Promise<PayoutsDto> {
    return this.billing.payouts(user);
  }

  @Roles("owner")
  @HttpCode(200)
  @Post("portal/payouts/start")
  start(
    @CurrentUser() user: FirmUser,
    @Body({ schema: startSchema }) body: z.infer<typeof startSchema>,
  ): Promise<LinkDto> {
    return this.billing.startPayouts(user, body.returnTo);
  }

  @Roles("owner")
  @HttpCode(200)
  @Post("portal/payouts/refresh")
  refresh(@CurrentUser() user: FirmUser): Promise<PayoutsDto> {
    return this.billing.refreshPayouts(user);
  }

  @Roles("owner")
  @HttpCode(200)
  @Post("portal/payouts/dashboard")
  dashboard(@CurrentUser() user: FirmUser): Promise<LinkDto> {
    return this.billing.dashboard(user);
  }

  @Roles("owner")
  @Get("portal/billing/card")
  card(@CurrentUser() user: FirmUser): Promise<CardDto> {
    return this.billing.card(user);
  }

  @Roles("owner")
  @HttpCode(200)
  @Post("portal/billing/card/setup")
  cardSetup(@CurrentUser() user: FirmUser): Promise<CardSetupDto> {
    return this.billing.cardSetup(user);
  }

  @Roles("owner")
  @HttpCode(200)
  @Post("portal/billing/card/confirm")
  confirmCard(
    @CurrentUser() user: FirmUser,
    @Body({ schema: cardConfirmSchema }) body: CardConfirmInput,
  ): Promise<CardDto> {
    return this.billing.confirmCard(user, body.setupIntentId);
  }

  /** Called by Stripe, not a browser: no login, the signature is the proof. */
  @Public()
  @SkipThrottle()
  @HttpCode(200)
  @Post("webhooks/stripe")
  async stripeWebhook(
    @Req() request: RawBodyRequest<Request>,
    @Headers("stripe-signature") signature: string | undefined,
  ): Promise<{ received: true }> {
    await this.billing.webhook(request.rawBody, signature);
    return { received: true };
  }
}
