import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
} from "@nestjs/common";
import {
  type CallDto,
  type CallJoinDto,
  type CheckInput,
  type CheckKindParam,
  checkKindParamSchema,
  checkSchema,
  CHECK_READERS,
  CHECKERS,
  type IdParam,
  idParamSchema,
  type PortalVideoCheckDto,
  type ReasonInput,
  reasonSchema,
  type RecheckDto,
  type RecheckPassInput,
  recheckPassSchema,
  type VideoCheckBookInput,
  videoCheckBookSchema,
  type VideoCheckDto,
  type WorkingHoursInput,
  workingHoursSchema,
} from "@gal/shared";
import { type AuthUser, CurrentUser, type FirmUser, Roles } from "../common/decorators.js";
import { ChecksService } from "./checks.service.js";
import { RechecksService } from "./rechecks.service.js";
import { VideoChecksService } from "./video-checks.service.js";

/** PRD 5.10, W11, A-03, A-22, A-24: checks, re-checks and video checks for platform staff. */
@Controller("admin")
export class ChecksController {
  constructor(
    @Inject(ChecksService) private readonly checks: ChecksService,
    @Inject(RechecksService) private readonly rechecks: RechecksService,
    @Inject(VideoChecksService) private readonly video: VideoChecksService,
  ) {}

  @Roles(...CHECKERS)
  @HttpCode(204)
  @Post("firms/:id/checks")
  tickFirm(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: checkSchema }) body: CheckInput,
  ): Promise<void> {
    return this.checks.tick(user, { entity: "firm", id: p.id }, body);
  }

  @Roles(...CHECKERS)
  @HttpCode(204)
  @Delete("firms/:id/checks/:kind")
  clearFirm(
    @CurrentUser() user: AuthUser,
    @Param({ schema: checkKindParamSchema }) p: CheckKindParam,
  ): Promise<void> {
    return this.checks.clear(user, { entity: "firm", id: p.id }, p.kind);
  }

  @Roles(...CHECKERS)
  @HttpCode(204)
  @Post("lawyers/:id/checks")
  tickLawyer(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: checkSchema }) body: CheckInput,
  ): Promise<void> {
    return this.checks.tick(user, { entity: "lawyer", id: p.id }, body);
  }

  @Roles(...CHECKERS)
  @HttpCode(204)
  @Delete("lawyers/:id/checks/:kind")
  clearLawyer(
    @CurrentUser() user: AuthUser,
    @Param({ schema: checkKindParamSchema }) p: CheckKindParam,
  ): Promise<void> {
    return this.checks.clear(user, { entity: "lawyer", id: p.id }, p.kind);
  }

  // ── Re-checks (W11) ─────────────────────────────────────────────────────────────────────

  @Roles(...CHECK_READERS)
  @Get("rechecks")
  listRechecks(@CurrentUser() user: AuthUser): Promise<RecheckDto[]> {
    return this.rechecks.list(user);
  }

  @Roles(...CHECKERS)
  @HttpCode(204)
  @Post("rechecks/:id/pass")
  pass(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: recheckPassSchema }) body: RecheckPassInput,
  ): Promise<void> {
    return this.rechecks.pass(user, p.id, body.items);
  }

  @Roles(...CHECKERS)
  @HttpCode(204)
  @Post("rechecks/:id/fail")
  fail(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: reasonSchema }) body: ReasonInput,
  ): Promise<void> {
    return this.rechecks.fail(user, p.id, body.reason);
  }

  // ── Video checks: the verifier's side (A-24) ────────────────────────────────────────────

  @Roles(...CHECKERS)
  @Get("availability")
  hours(@CurrentUser() user: AuthUser) {
    return this.video.hours(user);
  }

  @Roles(...CHECKERS)
  @Put("availability")
  saveHours(
    @CurrentUser() user: AuthUser,
    @Body({ schema: workingHoursSchema }) body: WorkingHoursInput,
  ) {
    return this.video.saveHours(user, body);
  }

  @Roles(...CHECKERS)
  @Get("video-checks")
  upcoming(@CurrentUser() user: AuthUser): Promise<VideoCheckDto[]> {
    return this.video.upcoming(user);
  }

  @Roles(...CHECKERS)
  @Header("Content-Type", "text/calendar; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="video-check.ics"')
  @Get("video-checks/:id/calendar.ics")
  staffCalendar(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<string> {
    return this.video.staffCalendar(user, p.id);
  }

  @Roles(...CHECKERS)
  @Get("video-checks/:id/call")
  staffCall(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<CallDto> {
    return this.video.staffCall(user, p.id);
  }

  @Roles(...CHECKERS)
  @HttpCode(200)
  @Post("video-checks/:id/call/join")
  staffJoin(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<CallJoinDto> {
    return this.video.staffJoin(user, p.id);
  }

  /** Nothing is tracked on leaving: the verifier ticks "Video check done" themselves. */
  @Roles(...CHECKERS)
  @HttpCode(204)
  @Post("video-checks/:id/call/leave")
  staffLeave(): void {}
}

/** P-40: the individual lawyer books and joins their video check. */
@Controller("portal/video-check")
export class PortalVideoCheckController {
  constructor(@Inject(VideoChecksService) private readonly video: VideoChecksService) {}

  @Roles("owner")
  @Get()
  get(@CurrentUser() user: FirmUser): Promise<PortalVideoCheckDto> {
    return this.video.portal(user);
  }

  @Roles("owner")
  @HttpCode(200)
  @Post()
  book(
    @CurrentUser() user: FirmUser,
    @Body({ schema: videoCheckBookSchema }) body: VideoCheckBookInput,
  ): Promise<VideoCheckDto> {
    return this.video.book(user, body.start);
  }

  @Roles("owner")
  @Header("Content-Type", "text/calendar; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="video-check.ics"')
  @Get("calendar.ics")
  calendar(@CurrentUser() user: FirmUser): Promise<string> {
    return this.video.portalCalendar(user);
  }

  @Roles("owner")
  @Get("call")
  call(@CurrentUser() user: FirmUser): Promise<CallDto> {
    return this.video.individualCall(user);
  }

  @Roles("owner")
  @HttpCode(200)
  @Post("call/join")
  join(@CurrentUser() user: FirmUser): Promise<CallJoinDto> {
    return this.video.individualJoin(user);
  }

  @Roles("owner")
  @HttpCode(204)
  @Post("call/leave")
  leave(): void {}
}
