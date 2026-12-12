import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  FIRM_MANAGERS,
  type FirmOfficesInput,
  firmOfficesSchema,
  type FirmProfileDto,
  type FirmProfileInput,
  firmProfileSchema,
  type OnboardingDto,
} from "@gal/shared";
import { CurrentUser, type FirmUser, Roles } from "../common/decorators.js";
import { MAX_UPLOAD_BYTES } from "../files/files.service.js";
import { OnboardingService } from "./onboarding.service.js";

@Controller("portal")
export class OnboardingController {
  constructor(@Inject(OnboardingService) private readonly onboarding: OnboardingService) {}

  @Roles(...FIRM_MANAGERS)
  @Get("firm")
  profile(@CurrentUser() user: FirmUser): Promise<FirmProfileDto> {
    return this.onboarding.profile(user);
  }

  @Roles(...FIRM_MANAGERS)
  @Put("firm/profile")
  @UseInterceptors(FileInterceptor("logo", { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } }))
  saveProfile(
    @CurrentUser() user: FirmUser,
    @Body({ schema: firmProfileSchema }) body: FirmProfileInput,
    @UploadedFile() logo: Express.Multer.File | undefined,
  ): Promise<FirmProfileDto> {
    return this.onboarding.saveProfile(user, body, logo);
  }

  @Roles(...FIRM_MANAGERS)
  @Put("firm/offices")
  saveOffices(
    @CurrentUser() user: FirmUser,
    @Body({ schema: firmOfficesSchema }) body: FirmOfficesInput,
  ): Promise<FirmProfileDto> {
    return this.onboarding.saveOffices(user, body);
  }

  @Roles(...FIRM_MANAGERS)
  @Get("onboarding")
  state(@CurrentUser() user: FirmUser): Promise<OnboardingDto> {
    return this.onboarding.onboarding(user);
  }

  @Roles("owner")
  @HttpCode(200)
  @Post("onboarding/submit")
  submit(@CurrentUser() user: FirmUser): Promise<OnboardingDto> {
    return this.onboarding.submit(user);
  }
}
