import { Body, Controller, Get, HttpCode, Inject, Param, Post, Req } from "@nestjs/common";
import {
  FIRM_ROLES,
  type FirmLegalDto,
  type LegalDocumentDto,
  type LegalKeyParam,
  legalKeyParamSchema,
  type LegalPublishInput,
  legalPublishSchema,
  PLATFORM_ROLES,
} from "@gal/shared";
import type { Request } from "express";
import {
  type AuthUser,
  CurrentUser,
  DeclarationFree,
  type FirmUser,
  Public,
  Roles,
} from "../common/decorators.js";
import { LegalService } from "./legal.service.js";

@Controller()
export class LegalController {
  constructor(@Inject(LegalService) private readonly legal: LegalService) {}

  @Public()
  @Get("public/legal/:key")
  document(@Param({ schema: legalKeyParamSchema }) p: LegalKeyParam): Promise<LegalDocumentDto> {
    return this.legal.document(p.key);
  }

  @Roles(...FIRM_ROLES)
  @Get("portal/legal")
  firmLegal(@CurrentUser() user: FirmUser): Promise<FirmLegalDto[]> {
    return this.legal.firmLegal(user.firmId);
  }

  @Roles("owner")
  @HttpCode(204)
  @Post("portal/legal/accept")
  accept(@CurrentUser() user: FirmUser, @Req() request: Request): Promise<void> {
    return this.legal.accept(user, request.ip ?? "unknown");
  }

  /** A-25: the verifier declaration, read and accepted before anything else. */
  @Roles("platform_verifier")
  @DeclarationFree()
  @Get("admin/declaration")
  async declaration(
    @CurrentUser() user: AuthUser,
  ): Promise<LegalDocumentDto & { accepted: boolean }> {
    const document = await this.legal.document("verifier_declaration");
    return { ...document, accepted: !(await this.legal.declarationNeeded(user.id)) };
  }

  @Roles("platform_verifier")
  @DeclarationFree()
  @HttpCode(204)
  @Post("admin/declaration/accept")
  acceptDeclaration(@CurrentUser() user: AuthUser, @Req() request: Request): Promise<void> {
    return this.legal.acceptDeclaration(user, request.ip ?? "unknown");
  }

  @Roles(...PLATFORM_ROLES)
  @Get("admin/legal")
  all(): Promise<LegalDocumentDto[]> {
    return this.legal.all();
  }

  @Roles(...PLATFORM_ROLES)
  @Get("admin/legal/:key")
  history(@Param({ schema: legalKeyParamSchema }) p: LegalKeyParam): Promise<LegalDocumentDto[]> {
    return this.legal.history(p.key);
  }

  @Roles("platform_admin")
  @Post("admin/legal/:key")
  publish(
    @CurrentUser() user: AuthUser,
    @Param({ schema: legalKeyParamSchema }) p: LegalKeyParam,
    @Body({ schema: legalPublishSchema }) body: LegalPublishInput,
  ): Promise<LegalDocumentDto> {
    return this.legal.publish(user, p.key, body);
  }
}
