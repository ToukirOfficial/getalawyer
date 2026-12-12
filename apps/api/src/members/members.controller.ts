import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Req,
  Res,
  UploadedFiles,
  UseInterceptors,
} from "@nestjs/common";
import { FileFieldsInterceptor } from "@nestjs/platform-express";
import { Throttle } from "@nestjs/throttler";
import {
  FIRM_MANAGERS,
  FIRM_ROLES,
  type IdParam,
  idParamSchema,
  type InviteAcceptInput,
  inviteAcceptSchema,
  type InviteCreateInput,
  inviteCreateSchema,
  type InvitePreviewDto,
  type LawyerDetailsInput,
  lawyerDetailsSchema,
  type LoginResponse,
  type MemberRoleInput,
  memberRoleSchema,
  type TeamDto,
  type TokenParam,
  tokenParamSchema,
} from "@gal/shared";
import type { Request, Response } from "express";
import { TokenService } from "../auth/token.service.js";
import { CurrentUser, type FirmUser, Public, Roles } from "../common/decorators.js";
import { MAX_UPLOAD_BYTES } from "../files/files.service.js";
import { type LawyerFiles, MembersService } from "./members.service.js";

type Uploaded = { photo?: Express.Multer.File[]; certificate?: Express.Multer.File[] } | undefined;

const lawyerUploads = () =>
  FileFieldsInterceptor(
    [
      { name: "photo", maxCount: 1 },
      { name: "certificate", maxCount: 1 },
    ],
    { limits: { fileSize: MAX_UPLOAD_BYTES, files: 2 } },
  );

const pick = (files: Uploaded): LawyerFiles => ({
  photo: files?.photo?.[0],
  certificate: files?.certificate?.[0],
});

@Controller()
export class MembersController {
  constructor(
    @Inject(MembersService) private readonly members: MembersService,
    @Inject(TokenService) private readonly tokens: TokenService,
  ) {}

  @Roles(...FIRM_MANAGERS)
  @Get("portal/members")
  async team(@CurrentUser() user: FirmUser): Promise<TeamDto> {
    await this.members.teamOnly(user);
    return this.members.team(user);
  }

  @Roles(...FIRM_MANAGERS)
  @Throttle({ default: { limit: 20, ttl: 10 * 60_000 } })
  @HttpCode(204)
  @Post("portal/invites")
  async invite(
    @CurrentUser() user: FirmUser,
    @Body({ schema: inviteCreateSchema }) body: InviteCreateInput,
  ): Promise<void> {
    await this.members.teamOnly(user);
    return this.members.invite(user, body);
  }

  @Roles(...FIRM_MANAGERS)
  @Throttle({ default: { limit: 20, ttl: 10 * 60_000 } })
  @HttpCode(204)
  @Post("portal/invites/:id/resend")
  async resend(
    @CurrentUser() user: FirmUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<void> {
    await this.members.teamOnly(user);
    return this.members.resendInvite(user, p.id);
  }

  @Roles(...FIRM_MANAGERS)
  @HttpCode(204)
  @Delete("portal/invites/:id")
  async cancel(
    @CurrentUser() user: FirmUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<void> {
    await this.members.teamOnly(user);
    return this.members.cancelInvite(user, p.id);
  }

  @Roles("owner")
  @HttpCode(204)
  @Patch("portal/members/:id")
  async changeRole(
    @CurrentUser() user: FirmUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: memberRoleSchema }) body: MemberRoleInput,
  ): Promise<void> {
    await this.members.teamOnly(user);
    return this.members.changeRole(user, p.id, body.role);
  }

  /** PRD W2 step 3: the owner confirms a new lawyer works for the firm. */
  @Roles("owner")
  @HttpCode(204)
  @Post("portal/members/:id/works-for-us")
  async confirmWorksForUs(
    @CurrentUser() user: FirmUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<void> {
    await this.members.teamOnly(user);
    return this.members.confirmWorksForUs(user, p.id);
  }

  @Roles("owner")
  @HttpCode(204)
  @Delete("portal/members/:id")
  async remove(
    @CurrentUser() user: FirmUser,
    @Param({ schema: idParamSchema }) p: IdParam,
  ): Promise<void> {
    await this.members.teamOnly(user);
    return this.members.remove(user, p.id);
  }

  @Roles(...FIRM_ROLES)
  @Get("portal/me/lawyer")
  myLawyer(@CurrentUser() user: FirmUser) {
    return this.members.myLawyer(user);
  }

  @Roles(...FIRM_ROLES)
  @Put("portal/me/lawyer")
  @UseInterceptors(lawyerUploads())
  saveMyLawyer(
    @CurrentUser() user: FirmUser,
    @Body({ schema: lawyerDetailsSchema }) body: LawyerDetailsInput,
    @UploadedFiles() files: Uploaded,
  ) {
    return this.members.saveMyLawyer(user, body, pick(files));
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 10 * 60_000 } })
  @Get("invites/:token")
  preview(@Param({ schema: tokenParamSchema }) p: TokenParam): Promise<InvitePreviewDto> {
    return this.members.invitePreview(p.token);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 10 * 60_000 } })
  @HttpCode(200)
  @Post("invites/:token")
  @UseInterceptors(lawyerUploads())
  async accept(
    @Param({ schema: tokenParamSchema }) p: TokenParam,
    @Body({ schema: inviteAcceptSchema }) body: InviteAcceptInput,
    @UploadedFiles() files: Uploaded,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResponse> {
    const session = await this.members.acceptInvite(
      p.token,
      body,
      pick(files),
      request.ip ?? "unknown",
    );
    this.tokens.setAuthCookies(response, session.accessToken, session.refreshToken);
    return { area: "portal" };
  }
}
