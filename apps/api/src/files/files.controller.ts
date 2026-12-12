import { Controller, Get, Header, Inject, Param } from "@nestjs/common";
import { type IdParam, idParamSchema, ROLES } from "@gal/shared";
import { type AuthUser, CurrentUser, Public, Roles } from "../common/decorators.js";
import { FilesService } from "./files.service.js";

@Controller()
export class FilesController {
  constructor(@Inject(FilesService) private readonly files: FilesService) {}

  @Public()
  @Header("Cache-Control", "public, max-age=3600")
  @Get("public/files/:id")
  openPublic(@Param({ schema: idParamSchema }) p: IdParam) {
    return this.files.openPublic(p.id);
  }

  @Roles(...ROLES)
  @Header("Cache-Control", "private, no-store")
  @Get("files/:id")
  open(@CurrentUser() user: AuthUser, @Param({ schema: idParamSchema }) p: IdParam) {
    return this.files.open(user, p.id);
  }
}
