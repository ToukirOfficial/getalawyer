import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  type DocumentDto,
  type DocumentUploadInput,
  documentUploadSchema,
  CHECKERS,
  FIRM_ROLES,
  type IdParam,
  idParamSchema,
  type ReasonInput,
  reasonSchema,
} from "@gal/shared";
import { type AuthUser, CurrentUser, type FirmUser, Roles } from "../common/decorators.js";
import { MAX_UPLOAD_BYTES } from "../files/files.service.js";
import { DocumentsService } from "./documents.service.js";

@Controller()
export class DocumentsController {
  constructor(@Inject(DocumentsService) private readonly documents: DocumentsService) {}

  @Roles(...FIRM_ROLES)
  @Get("portal/documents")
  list(@CurrentUser() user: FirmUser): Promise<DocumentDto[]> {
    return this.documents.list(user);
  }

  @Roles(...FIRM_ROLES)
  @Post("portal/documents")
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } }))
  upload(
    @CurrentUser() user: FirmUser,
    @Body({ schema: documentUploadSchema }) body: DocumentUploadInput,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<DocumentDto> {
    return this.documents.upload(user, body, file);
  }

  @Roles(...CHECKERS)
  @HttpCode(204)
  @Post("admin/documents/:id/approve")
  approve(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<void> {
    return this.documents.review(user, p.id, null);
  }

  @Roles(...CHECKERS)
  @HttpCode(204)
  @Post("admin/documents/:id/reject")
  reject(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: reasonSchema }) body: ReasonInput,
  ): Promise<void> {
    return this.documents.review(user, p.id, body.reason);
  }
}
