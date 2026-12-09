import { Body, Controller, Get, Inject, Put } from "@nestjs/common";
import {
  FIRM_ROLES,
  type NotificationPrefDto,
  type NotificationPrefsInput,
  notificationPrefsSchema,
} from "@gal/shared";
import { type AuthUser, CurrentUser, Roles } from "../common/decorators.js";
import { NotificationsService } from "./notifications.service.js";

const opts = (user: AuthUser) => ({
  manager: user.role === "owner" || user.role === "firm_admin",
  lawyer: user.lawyerId !== null,
});

/** P-30: each member's own choice of emails and push alerts. Nobody can change another's. */
@Roles(...FIRM_ROLES)
@Controller("portal/notification-prefs")
export class NotificationsController {
  constructor(@Inject(NotificationsService) private readonly notify: NotificationsService) {}

  @Get()
  get(@CurrentUser() user: AuthUser): Promise<NotificationPrefDto[]> {
    return this.notify.prefs(user.id, opts(user));
  }

  @Put()
  async save(
    @CurrentUser() user: AuthUser,
    @Body({ schema: notificationPrefsSchema }) body: NotificationPrefsInput,
  ): Promise<NotificationPrefDto[]> {
    await this.notify.savePrefs(user.id, body);
    return this.notify.prefs(user.id, opts(user));
  }
}
