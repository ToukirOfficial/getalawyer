import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from "@nestjs/common";
import {
  type AdminFirmDto,
  type AdminFirmQuery,
  adminFirmQuerySchema,
  type AdminFirmRowDto,
  type AdminLawyerDto,
  type AdminLawyerQuery,
  adminLawyerQuerySchema,
  type AdminLawyerRowDto,
  type FirmApproveInput,
  firmApproveSchema,
  type IdParam,
  idParamSchema,
  type ImmigrationAuthInput,
  immigrationAuthSchema,
  type Page,
  CHECK_READERS,
  CHECKERS,
  type ReasonInput,
  reasonSchema,
  type VerificationQueueDto,
} from "@gal/shared";
import { type AuthUser, CurrentUser, Roles } from "../common/decorators.js";
import { VerificationService } from "./verification.service.js";

/** Support reads; only a platform admin approves, rejects or suspends. */
@Controller("admin")
export class VerificationController {
  constructor(@Inject(VerificationService) private readonly verification: VerificationService) {}

  @Roles(...CHECK_READERS)
  @Get("verification")
  queue(): Promise<VerificationQueueDto> {
    return this.verification.queue();
  }

  @Roles(...CHECK_READERS)
  @Get("firms")
  firms(
    @Query({ schema: adminFirmQuerySchema }) q: AdminFirmQuery,
  ): Promise<Page<AdminFirmRowDto>> {
    return this.verification.firms(q);
  }

  @Roles(...CHECK_READERS)
  @Get("firms/:id")
  firm(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<AdminFirmDto> {
    return this.verification.firm(p.id, user);
  }

  @Roles(...CHECKERS)
  @HttpCode(204)
  @Post("firms/:id/approve")
  approveFirm(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: firmApproveSchema }) _body: FirmApproveInput,
  ): Promise<void> {
    return this.verification.approveFirm(user, p.id);
  }

  @Roles(...CHECKERS)
  @HttpCode(204)
  @Post("firms/:id/reject")
  rejectFirm(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: reasonSchema }) body: ReasonInput,
  ): Promise<void> {
    return this.verification.rejectFirm(user, p.id, body.reason);
  }

  @Roles(...CHECKERS)
  @HttpCode(204)
  @Post("firms/:id/suspend")
  suspendFirm(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: reasonSchema }) body: ReasonInput,
  ): Promise<void> {
    return this.verification.suspendFirm(user, p.id, body.reason);
  }

  @Roles(...CHECKERS)
  @HttpCode(204)
  @Post("firms/:id/unsuspend")
  unsuspendFirm(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<void> {
    return this.verification.unsuspendFirm(user, p.id);
  }

  @Roles(...CHECK_READERS)
  @Get("lawyers")
  lawyers(
    @Query({ schema: adminLawyerQuerySchema }) q: AdminLawyerQuery,
  ): Promise<Page<AdminLawyerRowDto>> {
    return this.verification.lawyers(q);
  }

  @Roles(...CHECK_READERS)
  @Get("lawyers/:id")
  lawyer(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<AdminLawyerDto> {
    return this.verification.lawyer(p.id, user);
  }

  @Roles(...CHECKERS)
  @HttpCode(204)
  @Post("lawyers/:id/approve")
  approveLawyer(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<void> {
    return this.verification.approveLawyer(user, p.id);
  }

  @Roles(...CHECKERS)
  @HttpCode(204)
  @Post("lawyers/:id/reject")
  rejectLawyer(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: reasonSchema }) body: ReasonInput,
  ): Promise<void> {
    return this.verification.rejectLawyer(user, p.id, body.reason);
  }

  @Roles(...CHECKERS)
  @HttpCode(204)
  @Post("lawyers/:id/suspend")
  suspendLawyer(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: reasonSchema }) body: ReasonInput,
  ): Promise<void> {
    return this.verification.suspendLawyer(user, p.id, body.reason);
  }

  @Roles(...CHECKERS)
  @HttpCode(204)
  @Post("lawyers/:id/unsuspend")
  unsuspendLawyer(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<void> {
    return this.verification.unsuspendLawyer(user, p.id);
  }

  @Roles(...CHECKERS)
  @HttpCode(204)
  @Post("lawyers/:id/immigration")
  setImmigration(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: immigrationAuthSchema }) body: ImmigrationAuthInput,
  ): Promise<void> {
    return this.verification.setImmigration(user, p.id, body.authorised);
  }
}
