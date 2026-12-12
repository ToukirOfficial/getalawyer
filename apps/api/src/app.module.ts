import {
  type DynamicModule,
  Global,
  Module,
  StandardSchemaValidationPipe,
  UnprocessableEntityException,
} from "@nestjs/common";
import { APP_FILTER, APP_GUARD, APP_PIPE } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { TOO_MANY_TRIES } from "@gal/shared";
import { AdminBookingsController } from "./admin/admin-bookings.controller.js";
import { AdminBookingsService } from "./admin/admin-bookings.service.js";
import { AdminController } from "./admin/admin.controller.js";
import { DisputesService } from "./admin/disputes.service.js";
import { AreasController } from "./admin/areas.controller.js";
import { DataRequestsController } from "./admin/data-requests.controller.js";
import { StaffController } from "./admin/staff.controller.js";
import { ChecksController, PortalVideoCheckController } from "./checks/checks.controller.js";
import { ChecksService } from "./checks/checks.service.js";
import { RechecksService } from "./checks/rechecks.service.js";
import { VideoChecksService } from "./checks/video-checks.service.js";
import { StaffService } from "./admin/staff.service.js";
import { DataRequestsService } from "./admin/data-requests.service.js";
import { ImpersonationController } from "./admin/impersonation.controller.js";
import { ImpersonationService } from "./admin/impersonation.service.js";
import { VerificationController } from "./admin/verification.controller.js";
import { VerificationService } from "./admin/verification.service.js";
import { AvailabilityController } from "./availability/availability.controller.js";
import { AvailabilityService } from "./availability/availability.service.js";
import { DirectoryController } from "./directory/directory.controller.js";
import { DirectoryService } from "./directory/directory.service.js";
import { GeoService } from "./directory/geo.service.js";
import { PresenceService } from "./directory/presence.service.js";
import { SellingController } from "./selling/selling.controller.js";
import { SellingService } from "./selling/selling.service.js";
import { SettingsController } from "./settings/settings.controller.js";
import { SettingsService } from "./settings/settings.service.js";
import { BookingsController } from "./bookings/bookings.controller.js";
import { BookingsService } from "./bookings/bookings.service.js";
import { ChangesService } from "./bookings/changes.service.js";
import { DailyService } from "./video/daily.service.js";
import { VideoController } from "./video/video.controller.js";
import { VideoService } from "./video/video.service.js";
import { PushService } from "./push/push.service.js";
import { RealtimeService } from "./realtime/realtime.service.js";
import { TalkNowController } from "./talk-now/talk-now.controller.js";
import { TalkNowService } from "./talk-now/talk-now.service.js";
import { AppealsService } from "./billing/appeals.service.js";
import { FeesController } from "./billing/fees.controller.js";
import { InvoicesService } from "./billing/invoices.service.js";
import { ReportsService } from "./billing/reports.service.js";
import { BillingController } from "./billing/billing.controller.js";
import { BillingService } from "./billing/billing.service.js";
import { DocumentsController } from "./documents/documents.controller.js";
import { DocumentsService } from "./documents/documents.service.js";
import { OnboardingController } from "./firms/onboarding.controller.js";
import { OnboardingService } from "./firms/onboarding.service.js";
import { LegalController } from "./legal/legal.controller.js";
import { LegalService } from "./legal/legal.service.js";
import { StripeService } from "./stripe/stripe.service.js";
import { AuthController } from "./auth/auth.controller.js";
import { AuthService } from "./auth/auth.service.js";
import { PasswordService } from "./auth/password.service.js";
import { ACCESS_COOKIE, TokenService } from "./auth/token.service.js";
import { CalendarController } from "./calendar/calendar.controller.js";
import { CalendarService } from "./calendar/calendar.service.js";
import { AuditService } from "./common/audit.service.js";
import { ComplianceService } from "./compliance/compliance.service.js";
import { AuthGuard } from "./common/auth.guard.js";
import { TurnstileService } from "./common/turnstile.service.js";
import { UploadErrorsFilter } from "./common/upload-errors.filter.js";
import { APP_CONFIG, type AppConfig } from "./config.js";
import { FilesController } from "./files/files.controller.js";
import { FilesService } from "./files/files.service.js";
import { FirmsController } from "./firms/firms.controller.js";
import { FirmsService } from "./firms/firms.service.js";
import { HealthController } from "./health/health.controller.js";
import { MembersController } from "./members/members.controller.js";
import { MembersService } from "./members/members.service.js";
import { NotificationsController } from "./notifications/notifications.controller.js";
import { NotificationsService } from "./notifications/notifications.service.js";
import { PrismaModule } from "./prisma/prisma.module.js";
import { QueueService } from "./queue/queue.service.js";
import { SraService } from "./sra/sra.service.js";

@Global()
@Module({})
class ConfigModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: ConfigModule,
      providers: [{ provide: APP_CONFIG, useValue: config }],
      exports: [APP_CONFIG],
    };
  }
}

@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    const tokens = new TokenService(config);
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(config),
        ThrottlerModule.forRoot({
          // The general limit. Login, sign-up and password routes set tighter ones.
          throttlers: [{ ttl: 60_000, limit: 300 }],
          errorMessage: TOO_MANY_TRIES,
          skipIf: () => !config.rateLimitEnabled,
          // A logged-in person has their own count, so a firm sharing one office connection
          // does not run into one limit. Anyone else is counted by address.
          getTracker: async (req: { ip?: string; cookies?: Record<string, string> }) => {
            const token = await tokens.verifyAccessToken(req.cookies?.[ACCESS_COOKIE]);
            return token ? `user:${token.userId}` : (req.ip ?? "unknown");
          },
        }),
        PrismaModule,
      ],
      controllers: [
        HealthController,
        AuthController,
        FirmsController,
        MembersController,
        FilesController,
        AdminController,
        AdminBookingsController,
        OnboardingController,
        DocumentsController,
        LegalController,
        BillingController,
        FeesController,
        VerificationController,
        AreasController,
        ImpersonationController,
        DataRequestsController,
        StaffController,
        ChecksController,
        PortalVideoCheckController,
        NotificationsController,
        CalendarController,
        SettingsController,
        SellingController,
        AvailabilityController,
        DirectoryController,
        BookingsController,
        VideoController,
        TalkNowController,
      ],
      providers: [
        QueueService,
        NotificationsService,
        AuditService,
        TurnstileService,
        PasswordService,
        TokenService,
        AuthService,
        SraService,
        FilesService,
        FirmsService,
        MembersService,
        LegalService,
        StripeService,
        OnboardingService,
        DocumentsService,
        BillingService,
        VerificationService,
        SettingsService,
        SellingService,
        AvailabilityService,
        PresenceService,
        GeoService,
        DirectoryService,
        BookingsService,
        ChangesService,
        DailyService,
        VideoService,
        PushService,
        RealtimeService,
        TalkNowService,
        InvoicesService,
        AppealsService,
        ReportsService,
        AdminBookingsService,
        DisputesService,
        ComplianceService,
        ImpersonationService,
        DataRequestsService,
        StaffService,
        ChecksService,
        RechecksService,
        VideoChecksService,
        CalendarService,
        // Order matters: rate limit, then login and role.
        { provide: APP_FILTER, useClass: UploadErrorsFilter },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: AuthGuard },
        {
          provide: APP_PIPE,
          useValue: new StandardSchemaValidationPipe({
            // 422 with one message per field, so forms can show them in place.
            exceptionFactory: (issues) =>
              new UnprocessableEntityException({
                message: "Some fields need fixing",
                fields: issues.map((issue) => ({
                  field: (issue.path ?? [])
                    .map((part) => String(typeof part === "object" ? part.key : part))
                    .join("."),
                  message: issue.message,
                })),
              }),
          }),
        },
      ],
    };
  }
}
