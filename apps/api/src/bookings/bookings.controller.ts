import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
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
  type Page,
  type SlugParam,
  slugParamSchema,
  type TokenParam,
  tokenParamSchema,
} from "@gal/shared";
import type { Request } from "express";
import { CurrentUser, type FirmUser, Public, Roles } from "../common/decorators.js";
import { TurnstileService } from "../common/turnstile.service.js";
import { BookingsService } from "./bookings.service.js";

const TEN_MINUTES = 10 * 60_000;

@Controller()
export class BookingsController {
  constructor(
    @Inject(BookingsService) private readonly bookings: BookingsService,
    @Inject(TurnstileService) private readonly turnstile: TurnstileService,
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
  confirm(@Param({ schema: idParamSchema }) p: IdParam): Promise<BookingTokenDto> {
    return this.bookings.confirm(p.id);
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
  @Header("Content-Type", "text/calendar; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="appointment.ics"')
  @Get("public/bookings/:token/calendar")
  calendarFile(@Param({ schema: tokenParamSchema }) p: TokenParam): Promise<string> {
    return this.bookings.calendarFile(p.token);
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
