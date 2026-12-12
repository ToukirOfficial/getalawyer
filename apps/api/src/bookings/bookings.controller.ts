import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import {
  type BookingCalendarQuery,
  bookingCalendarQuerySchema,
  type BookingDetailDto,
  type BookingLinkDto,
  type BookingQuery,
  bookingQuerySchema,
  type BookingRowDto,
  type BookingSlotsQuery,
  bookingSlotsQuerySchema,
  type BookingTokenDto,
  type CheckoutDto,
  type CheckoutInput,
  checkoutSchema,
  type ClientBookingDto,
  FIRM_MANAGERS,
  FIRM_ROLES,
  type IdParam,
  idParamSchema,
  type MyDayDto,
  type OutcomeInput,
  outcomeSchema,
  type Page,
  type ReasonInput,
  reasonSchema,
  type ReportInput,
  reportSchema,
  type RescheduleInput,
  rescheduleSchema,
  type ReviewInput,
  reviewSchema,
  type SlotDto,
  type SlugParam,
  slugParamSchema,
  type TokenParam,
  tokenParamSchema,
} from "@gal/shared";
import type { Request, Response } from "express";
import { CurrentUser, type FirmUser, Public, Roles } from "../common/decorators.js";
import { sendCalendar } from "../common/download.js";
import { TurnstileService } from "../common/turnstile.service.js";
import { TalkNowService } from "../talk-now/talk-now.service.js";
import { BookingsService } from "./bookings.service.js";
import { ChangesService } from "./changes.service.js";

const TEN_MINUTES = 10 * 60_000;

@Controller()
export class BookingsController {
  constructor(
    @Inject(BookingsService) private readonly bookings: BookingsService,
    @Inject(ChangesService) private readonly changes: ChangesService,
    @Inject(TurnstileService) private readonly turnstile: TurnstileService,
    @Inject(TalkNowService) private readonly talkNow: TalkNowService,
  ) {}

  /** Holds the slot and starts the payment. Clients have no account, so this is public. */
  @Public()
  @Throttle({ default: { limit: 10, ttl: TEN_MINUTES } })
  @Post("public/firms/:slug/checkouts")
  async start(
    @Param({ schema: slugParamSchema }) p: SlugParam,
    @Body({ schema: checkoutSchema }) body: CheckoutInput,
    @Req() request: Request,
  ): Promise<CheckoutDto> {
    // A filled honeypot is a bot.
    if (body.website) throw new BadRequestException("Please try again.");
    await this.turnstile.verify(body.turnstileToken, request.ip);
    return this.bookings.start(p.slug, body, request.ip ?? "unknown");
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: TEN_MINUTES } })
  @HttpCode(200)
  @Post("public/checkouts/:id/confirm")
  async confirm(@Param({ schema: idParamSchema }) p: IdParam): Promise<BookingTokenDto> {
    // A talk-now checkout becomes a request to the lawyer; anything else becomes a booking.
    return (await this.talkNow.request(p.id)) ?? this.bookings.confirm(p.id);
  }

  /** The secret in the link is the client's key to this one booking. */
  @Public()
  @Throttle({ default: { limit: 60, ttl: TEN_MINUTES } })
  @Get("public/bookings/:token")
  clientBooking(@Param({ schema: tokenParamSchema }) p: TokenParam): Promise<ClientBookingDto> {
    return this.bookings.clientBooking(p.token);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: TEN_MINUTES } })
  @Get("public/bookings/:token/calendar")
  async calendarFile(
    @Param({ schema: tokenParamSchema }) p: TokenParam,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string> {
    const file = await this.bookings.calendarFile(p.token);
    sendCalendar(res, "appointment.ics");
    return file;
  }

  // Everything below this line on the client's page changes the booking, so it is throttled harder.

  @Public()
  @Throttle({ default: { limit: 10, ttl: TEN_MINUTES } })
  @HttpCode(200)
  @Post("public/bookings/:token/cancel")
  clientCancel(@Param({ schema: tokenParamSchema }) p: TokenParam): Promise<ClientBookingDto> {
    return this.changes.clientCancel(p.token);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: TEN_MINUTES } })
  @Get("public/bookings/:token/slots")
  slots(
    @Param({ schema: tokenParamSchema }) p: TokenParam,
    @Query({ schema: bookingSlotsQuerySchema }) query: BookingSlotsQuery,
  ): Promise<SlotDto[]> {
    return this.changes.slots(p.token, query);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: TEN_MINUTES } })
  @HttpCode(200)
  @Post("public/bookings/:token/reschedule")
  reschedule(
    @Param({ schema: tokenParamSchema }) p: TokenParam,
    @Body({ schema: rescheduleSchema }) body: RescheduleInput,
  ): Promise<BookingTokenDto> {
    return this.changes.reschedule(p.token, body.start);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: TEN_MINUTES } })
  @HttpCode(200)
  @Post("public/bookings/:token/report")
  report(
    @Param({ schema: tokenParamSchema }) p: TokenParam,
    @Body({ schema: reportSchema }) body: ReportInput,
  ): Promise<ClientBookingDto> {
    return this.changes.report(p.token, body);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: TEN_MINUTES } })
  @HttpCode(200)
  @Post("public/bookings/:token/review")
  review(
    @Param({ schema: tokenParamSchema }) p: TokenParam,
    @Body({ schema: reviewSchema }) body: ReviewInput,
  ): Promise<ClientBookingDto> {
    return this.changes.review(p.token, body);
  }

  @Roles(...FIRM_ROLES)
  @Get("portal/bookings")
  list(
    @CurrentUser() user: FirmUser,
    @Query({ schema: bookingQuerySchema }) query: BookingQuery,
  ): Promise<Page<BookingRowDto>> {
    return this.bookings.list(user, query);
  }

  @Roles(...FIRM_ROLES)
  @Get("portal/bookings/calendar")
  calendar(
    @CurrentUser() user: FirmUser,
    @Query({ schema: bookingCalendarQuerySchema }) query: BookingCalendarQuery,
  ): Promise<BookingRowDto[]> {
    return this.bookings.calendar(user, query);
  }

  @Roles(...FIRM_ROLES)
  @Get("portal/bookings/:id")
  detail(
    @CurrentUser() user: FirmUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<BookingDetailDto> {
    return this.bookings.detail(user, p.id);
  }

  /** A lawyer can cancel or mark their own bookings; owners and admins any in the firm. */
  @Roles(...FIRM_ROLES)
  @HttpCode(200)
  @Post("portal/bookings/:id/cancel")
  firmCancel(
    @CurrentUser() user: FirmUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: reasonSchema }) body: ReasonInput,
  ): Promise<BookingDetailDto> {
    return this.changes.firmCancel(user, p.id, body.reason);
  }

  @Roles(...FIRM_ROLES)
  @HttpCode(200)
  @Post("portal/bookings/:id/outcome")
  outcome(
    @CurrentUser() user: FirmUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: outcomeSchema }) body: OutcomeInput,
  ): Promise<BookingDetailDto> {
    return this.changes.markOutcome(user, p.id, body.outcome);
  }

  @Roles(...FIRM_ROLES)
  @Get("portal/my-day")
  myDay(@CurrentUser() user: FirmUser): Promise<MyDayDto> {
    return this.bookings.myDay(user);
  }

  @Roles(...FIRM_MANAGERS)
  @Get("portal/booking-link")
  bookingLink(@CurrentUser() user: FirmUser): Promise<BookingLinkDto> {
    return this.bookings.bookingLink(user);
  }
}
