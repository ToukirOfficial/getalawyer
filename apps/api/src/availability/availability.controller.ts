import { Body, Controller, Delete, Get, Inject, Param, Post, Put } from "@nestjs/common";
import {
  type AvailabilityDto,
  FIRM_ROLES,
  type FirmLawyerDto,
  type IdParam,
  idParamSchema,
  type LawyerTimeOffParam,
  lawyerTimeOffParamSchema,
  type TimeOffInput,
  timeOffSchema,
  type WorkingHoursInput,
  workingHoursSchema,
} from "@gal/shared";
import { CurrentUser, type FirmUser, Roles } from "../common/decorators.js";
import { AvailabilityService } from "./availability.service.js";

/** Open to every firm role; the service lets a lawyer touch only their own hours. */
@Controller("portal/lawyers")
export class AvailabilityController {
  constructor(@Inject(AvailabilityService) private readonly availability: AvailabilityService) {}

  @Roles(...FIRM_ROLES)
  @Get()
  lawyers(@CurrentUser() user: FirmUser): Promise<FirmLawyerDto[]> {
    return this.availability.lawyers(user);
  }

  @Roles(...FIRM_ROLES)
  @Get(":id/availability")
  get(
    @CurrentUser() user: FirmUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<AvailabilityDto> {
    return this.availability.availability(user, p.id);
  }

  @Roles(...FIRM_ROLES)
  @Put(":id/hours")
  saveHours(
    @CurrentUser() user: FirmUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: workingHoursSchema }) body: WorkingHoursInput,
  ): Promise<AvailabilityDto> {
    return this.availability.saveHours(user, p.id, body);
  }

  @Roles(...FIRM_ROLES)
  @Post(":id/time-off")
  addTimeOff(
    @CurrentUser() user: FirmUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: timeOffSchema }) body: TimeOffInput,
  ): Promise<AvailabilityDto> {
    return this.availability.addTimeOff(user, p.id, body);
  }

  @Roles(...FIRM_ROLES)
  @Delete(":id/time-off/:timeOffId")
  removeTimeOff(
    @CurrentUser() user: FirmUser,
    @Param({ schema: lawyerTimeOffParamSchema }) p: LawyerTimeOffParam,
  ): Promise<AvailabilityDto> {
    return this.availability.removeTimeOff(user, p.id, p.timeOffId);
  }
}
