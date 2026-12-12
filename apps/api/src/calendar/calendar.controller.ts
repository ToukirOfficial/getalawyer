import { Controller, Delete, Get, HttpCode, Inject, Param, Post, Query, Res } from "@nestjs/common";
import {
  type CalendarCallbackQuery,
  type CalendarProvider,
  type CalendarStatusDto,
  FIRM_MANAGERS,
  FIRM_ROLES,
  type LawyerCalendarDto,
  calendarCallbackQuerySchema,
  calendarProviderParamSchema,
  lawyerIdParamSchema,
} from "@gal/shared";
import type { Response } from "express";
import { CurrentUser, type FirmUser, Roles } from "../common/decorators.js";
import { CalendarService } from "./calendar.service.js";

/** P-13: link a Google or Outlook calendar. */
@Roles(...FIRM_ROLES)
@Controller("portal/calendar")
export class CalendarController {
  constructor(@Inject(CalendarService) private readonly calendars: CalendarService) {}

  @Get()
  status(@CurrentUser() user: FirmUser): Promise<CalendarStatusDto> {
    return this.calendars.status(user);
  }

  @Roles(...FIRM_MANAGERS)
  @Get("team")
  team(@CurrentUser() user: FirmUser): Promise<LawyerCalendarDto[]> {
    return this.calendars.team(user);
  }

  @HttpCode(200)
  @Post(":provider/connect")
  connect(
    @CurrentUser() user: FirmUser,
    @Param({ schema: calendarProviderParamSchema }) p: { provider: CalendarProvider },
  ): Promise<{ url: string }> {
    return this.calendars.connect(user, p.provider);
  }

  /** Google or Microsoft send the browser here after the lawyer agreed (or said no). */
  @Get("callback")
  async callback(
    @CurrentUser() user: FirmUser,
    @Query({ schema: calendarCallbackQuerySchema }) q: CalendarCallbackQuery,
    @Res() response: Response,
  ): Promise<void> {
    response.redirect(303, await this.calendars.callback(user, q));
  }

  @HttpCode(204)
  @Delete(":lawyerId")
  disconnect(
    @CurrentUser() user: FirmUser,
    @Param({ schema: lawyerIdParamSchema }) p: { lawyerId: string },
  ): Promise<void> {
    return this.calendars.disconnect(user, p.lawyerId);
  }
}
