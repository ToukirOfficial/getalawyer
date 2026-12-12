import { BadRequestException, Body, Controller, Get, Inject, Put } from "@nestjs/common";
import { PLATFORM_ROLES, type SettingsDto, type SettingsInput, settingsSchema } from "@gal/shared";
import { type AuthUser, CurrentUser, Roles } from "../common/decorators.js";
import { SettingsService } from "./settings.service.js";

@Controller("admin/settings")
export class SettingsController {
  constructor(@Inject(SettingsService) private readonly settings: SettingsService) {}

  @Roles(...PLATFORM_ROLES)
  @Get()
  get(): Promise<SettingsDto> {
    return this.settings.get();
  }

  @Roles("platform_admin")
  @Put()
  save(
    @CurrentUser() user: AuthUser,
    @Body({ schema: settingsSchema }) body: SettingsInput,
  ): Promise<SettingsDto> {
    if (body.priceMinPence >= body.priceMaxPence) {
      throw new BadRequestException("The lowest price must be below the highest price");
    }
    return this.settings.save(user, body);
  }
}
