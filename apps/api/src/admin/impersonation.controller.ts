import { Controller, Delete, HttpCode, Inject, Param, Post, Res } from "@nestjs/common";
import { type ImpersonationDto, PLATFORM_ROLES, firmIdParamSchema } from "@gal/shared";
import type { Response } from "express";
import { type AuthUser, CurrentUser, Roles } from "../common/decorators.js";
import { ImpersonationService } from "./impersonation.service.js";

/** A-18: open and close a read-only view of a firm's portal. */
@Roles(...PLATFORM_ROLES)
@Controller("admin/impersonate")
export class ImpersonationController {
  constructor(@Inject(ImpersonationService) private readonly views: ImpersonationService) {}

  @HttpCode(200)
  @Post(":firmId")
  start(
    @CurrentUser() staff: AuthUser,
    @Param({ schema: firmIdParamSchema }) p: { firmId: string },
    @Res({ passthrough: true }) response: Response,
  ): Promise<ImpersonationDto> {
    return this.views.start(staff, p.firmId, response);
  }

  @HttpCode(204)
  @Delete()
  end(
    @CurrentUser() staff: AuthUser,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    return this.views.end(staff, response);
  }
}
