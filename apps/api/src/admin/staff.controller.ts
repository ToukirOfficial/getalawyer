import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post } from "@nestjs/common";
import {
  type IdParam,
  idParamSchema,
  type StaffCreateInput,
  staffCreateSchema,
  type StaffDto,
  type StaffUpdateInput,
  staffUpdateSchema,
} from "@gal/shared";
import { type AuthUser, CurrentUser, Roles } from "../common/decorators.js";
import { StaffService } from "./staff.service.js";

/** A-23: platform admin only. */
@Roles("platform_admin")
@Controller("admin/staff")
export class StaffController {
  constructor(@Inject(StaffService) private readonly staff: StaffService) {}

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<StaffDto[]> {
    return this.staff.list(user);
  }

  @Get("firms")
  firms(): Promise<{ id: string; name: string }[]> {
    return this.staff.firms();
  }

  @HttpCode(204)
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: staffCreateSchema }) body: StaffCreateInput,
  ): Promise<void> {
    return this.staff.create(user, body);
  }

  @HttpCode(204)
  @Patch(":id")
  update(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: staffUpdateSchema }) body: StaffUpdateInput,
  ): Promise<void> {
    return this.staff.update(user, p.id, body);
  }
}
