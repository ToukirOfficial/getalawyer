import { Body, Controller, Get, Header, HttpCode, Inject, Post } from "@nestjs/common";
import {
  type DataDeleteInput,
  type DataRequestInput,
  type DataRequestPreviewDto,
  type DataRequestRowDto,
  dataDeleteSchema,
  dataRequestSchema,
} from "@gal/shared";
import { type AuthUser, CurrentUser, Roles } from "../common/decorators.js";
import { DataRequestsService } from "./data-requests.service.js";

/** A-15: client data export and deletion. Platform admin only: support cannot. */
@Roles("platform_admin")
@Controller("admin/data-requests")
export class DataRequestsController {
  constructor(@Inject(DataRequestsService) private readonly requests: DataRequestsService) {}

  @Get()
  list(): Promise<DataRequestRowDto[]> {
    return this.requests.list();
  }

  /** A look-up only: says what is held, changes nothing and is not recorded. */
  @HttpCode(200)
  @Post("preview")
  preview(
    @Body({ schema: dataRequestSchema }) body: DataRequestInput,
  ): Promise<DataRequestPreviewDto> {
    return this.requests.preview(body.email);
  }

  @HttpCode(200)
  @Header("Content-Disposition", 'attachment; filename="client-data.json"')
  @Header("Cache-Control", "no-store")
  @Post("export")
  export(
    @CurrentUser() admin: AuthUser,
    @Body({ schema: dataRequestSchema }) body: DataRequestInput,
  ): Promise<Record<string, unknown>> {
    return this.requests.export(admin, body.email);
  }

  @HttpCode(200)
  @Post("delete")
  remove(
    @CurrentUser() admin: AuthUser,
    @Body({ schema: dataDeleteSchema }) body: DataDeleteInput,
  ): Promise<DataRequestPreviewDto> {
    return this.requests.remove(admin, body.email);
  }
}
