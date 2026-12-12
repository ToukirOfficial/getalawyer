import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Res,
} from "@nestjs/common";
import {
  type AdminInvoiceDto,
  type AppealDecisionInput,
  appealDecisionSchema,
  type AppealInput,
  type AppealQuery,
  appealQuerySchema,
  type AppealRowDto,
  appealSchema,
  type BookingDetailDto,
  type ExportQuery,
  exportQuerySchema,
  FIRM_MANAGERS,
  type FirmDashboardDto,
  type FirmInvoicesDto,
  type IdParam,
  idParamSchema,
  type InvoiceQuery,
  invoiceQuerySchema,
  type Page,
  PLATFORM_ROLES,
} from "@gal/shared";
import type { Response } from "express";
import { type AuthUser, CurrentUser, type FirmUser, Roles } from "../common/decorators.js";
import { AppealsService } from "./appeals.service.js";
import { InvoicesService } from "./invoices.service.js";
import { ReportsService } from "./reports.service.js";

/**
 * Fees and firm billing. Invoices are the owner's only; the firm admin also sees the
 * dashboard, the export and the fee appeal. Only a platform admin decides or moves money.
 */
@Controller()
export class FeesController {
  constructor(
    @Inject(AppealsService) private readonly appeals: AppealsService,
    @Inject(InvoicesService) private readonly invoices: InvoicesService,
    @Inject(ReportsService) private readonly reports: ReportsService,
  ) {}

  @Roles(...FIRM_MANAGERS)
  @Get("portal/dashboard")
  dashboard(@CurrentUser() user: FirmUser): Promise<FirmDashboardDto> {
    return this.reports.dashboard(user);
  }

  @Roles(...FIRM_MANAGERS)
  @Header("Cache-Control", "private, no-store")
  @Get("portal/export/bookings")
  async export(
    @CurrentUser() user: FirmUser,
    @Query({ schema: exportQuerySchema }) q: ExportQuery,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string> {
    const csv = await this.reports.exportCsv(user, q);
    // Set only once the file exists, so an error still goes out as JSON.
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="bookings-${q.from}-to-${q.to}.csv"`,
    );
    return csv;
  }

  @Roles(...FIRM_MANAGERS)
  @HttpCode(200)
  @Post("portal/bookings/:id/appeal")
  appeal(
    @CurrentUser() user: FirmUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: appealSchema }) body: AppealInput,
  ): Promise<BookingDetailDto> {
    return this.appeals.create(user, p.id, body);
  }

  @Roles("owner")
  @Get("portal/invoices")
  firmInvoices(@CurrentUser() user: FirmUser): Promise<FirmInvoicesDto> {
    return this.invoices.forFirm(user);
  }

  @Roles("owner")
  @Header("Cache-Control", "private, no-store")
  @Get("portal/invoices/:id/pdf")
  firmPdf(@CurrentUser() user: FirmUser, @Param({ schema: idParamSchema }) p: IdParam) {
    return this.invoices.openPdf(user, p.id);
  }

  @Roles(...PLATFORM_ROLES)
  @Get("admin/appeals")
  listAppeals(@Query({ schema: appealQuerySchema }) q: AppealQuery): Promise<Page<AppealRowDto>> {
    return this.appeals.list(q);
  }

  @Roles("platform_admin")
  @HttpCode(200)
  @Post("admin/appeals/:id/decision")
  decide(
    @CurrentUser() admin: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: appealDecisionSchema }) body: AppealDecisionInput,
  ): Promise<AppealRowDto> {
    return this.appeals.decide(admin, p.id, body);
  }

  @Roles(...PLATFORM_ROLES)
  @Get("admin/invoices")
  listInvoices(
    @Query({ schema: invoiceQuerySchema }) q: InvoiceQuery,
  ): Promise<Page<AdminInvoiceDto>> {
    return this.invoices.list(q);
  }

  @Roles(...PLATFORM_ROLES)
  @Header("Cache-Control", "private, no-store")
  @Get("admin/invoices/:id/pdf")
  adminPdf(@CurrentUser() user: AuthUser, @Param({ schema: idParamSchema }) p: IdParam) {
    return this.invoices.openPdf(user, p.id);
  }

  @Roles("platform_admin")
  @HttpCode(200)
  @Post("admin/invoices/:id/retry")
  retry(
    @CurrentUser() admin: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<AdminInvoiceDto> {
    return this.invoices.retry(admin, p.id);
  }

  @Roles("platform_admin")
  @HttpCode(200)
  @Post("admin/invoices/:id/mark-paid")
  markPaid(
    @CurrentUser() admin: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<AdminInvoiceDto> {
    return this.invoices.markPaid(admin, p.id);
  }
}
