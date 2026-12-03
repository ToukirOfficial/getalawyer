import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Query } from "@nestjs/common";
import {
  type AdminBookingDetailDto,
  type AdminBookingQuery,
  adminBookingQuerySchema,
  type AdminBookingRowDto,
  type DisputeCreateInput,
  disputeCreateSchema,
  type DisputeDetailDto,
  type DisputeQuery,
  disputeQuerySchema,
  type DisputeRowDto,
  type DisputeUpdateInput,
  disputeUpdateSchema,
  type IdParam,
  idParamSchema,
  type NoteInput,
  noteSchema,
  type Page,
  PLATFORM_ROLES,
  type RefundInput,
  refundSchema,
} from "@gal/shared";
import { type AuthUser, CurrentUser, Roles } from "../common/decorators.js";
import { AdminBookingsService } from "./admin-bookings.service.js";
import { DisputesService } from "./disputes.service.js";

/** Support can read bookings and work disputes. Only a platform admin moves money. */
@Roles(...PLATFORM_ROLES)
@Controller("admin")
export class AdminBookingsController {
  constructor(
    @Inject(AdminBookingsService) private readonly bookings: AdminBookingsService,
    @Inject(DisputesService) private readonly disputes: DisputesService,
  ) {}

  @Get("bookings")
  list(
    @Query({ schema: adminBookingQuerySchema }) q: AdminBookingQuery,
  ): Promise<Page<AdminBookingRowDto>> {
    return this.bookings.list(q);
  }

  @Get("bookings/:id")
  detail(@Param({ schema: idParamSchema }) p: IdParam): Promise<AdminBookingDetailDto> {
    return this.bookings.detail(p.id);
  }

  @Roles("platform_admin")
  @HttpCode(200)
  @Post("bookings/:id/refund")
  refund(
    @CurrentUser() admin: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: refundSchema }) body: RefundInput,
  ): Promise<AdminBookingDetailDto> {
    return this.bookings.refund(admin, p.id, body);
  }

  @Get("disputes")
  listDisputes(
    @Query({ schema: disputeQuerySchema }) q: DisputeQuery,
  ): Promise<Page<DisputeRowDto>> {
    return this.disputes.list(q);
  }

  @Get("disputes/:id")
  dispute(@Param({ schema: idParamSchema }) p: IdParam): Promise<DisputeDetailDto> {
    return this.disputes.detail(p.id);
  }

  @Post("disputes")
  openDispute(
    @CurrentUser() admin: AuthUser,
    @Body({ schema: disputeCreateSchema }) body: DisputeCreateInput,
  ): Promise<DisputeDetailDto> {
    return this.disputes.create(admin, body);
  }

  @Patch("disputes/:id")
  updateDispute(
    @CurrentUser() admin: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: disputeUpdateSchema }) body: DisputeUpdateInput,
  ): Promise<DisputeDetailDto> {
    return this.disputes.update(admin, p.id, body);
  }

  @Post("disputes/:id/notes")
  addNote(
    @CurrentUser() admin: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: noteSchema }) body: NoteInput,
  ): Promise<DisputeDetailDto> {
    return this.disputes.addNote(admin, p.id, body.body);
  }
}
