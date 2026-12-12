import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Put } from "@nestjs/common";
import {
  type BookingSettingsDto,
  type BookingSettingsInput,
  bookingSettingsSchema,
  FIRM_MANAGERS,
  type IdParam,
  idParamSchema,
  type IdsInput,
  idsSchema,
  type ServiceDto,
  type ServiceInput,
  type ServicesDto,
  serviceSchema,
  type TalkNowPricesDto,
  type TalkNowPricesInput,
  talkNowPricesSchema,
} from "@gal/shared";
import { CurrentUser, type FirmUser, Roles } from "../common/decorators.js";
import { SellingService } from "./selling.service.js";

/** Owner and firm admin only: lawyers do not set what the firm sells. */
@Controller("portal")
export class SellingController {
  constructor(@Inject(SellingService) private readonly selling: SellingService) {}

  @Roles(...FIRM_MANAGERS)
  @Get("services")
  services(@CurrentUser() user: FirmUser): Promise<ServicesDto> {
    return this.selling.services(user);
  }

  @Roles(...FIRM_MANAGERS)
  @Post("services")
  create(
    @CurrentUser() user: FirmUser,
    @Body({ schema: serviceSchema }) body: ServiceInput,
  ): Promise<ServiceDto> {
    return this.selling.createService(user, body);
  }

  @Roles(...FIRM_MANAGERS)
  @HttpCode(204)
  @Put("services/order")
  order(@CurrentUser() user: FirmUser, @Body({ schema: idsSchema }) body: IdsInput): Promise<void> {
    return this.selling.orderServices(user, body.ids);
  }

  @Roles(...FIRM_MANAGERS)
  @Put("services/:id")
  update(
    @CurrentUser() user: FirmUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: serviceSchema }) body: ServiceInput,
  ): Promise<ServiceDto> {
    return this.selling.updateService(user, p.id, body);
  }

  @Roles(...FIRM_MANAGERS)
  @Get("talk-now-prices")
  talkNowPrices(@CurrentUser() user: FirmUser): Promise<TalkNowPricesDto> {
    return this.selling.talkNowPrices(user);
  }

  @Roles(...FIRM_MANAGERS)
  @Put("talk-now-prices")
  saveTalkNowPrices(
    @CurrentUser() user: FirmUser,
    @Body({ schema: talkNowPricesSchema }) body: TalkNowPricesInput,
  ): Promise<TalkNowPricesDto> {
    return this.selling.saveTalkNowPrices(user, body);
  }

  @Roles(...FIRM_MANAGERS)
  @Get("booking-settings")
  bookingSettings(@CurrentUser() user: FirmUser): Promise<BookingSettingsDto> {
    return this.selling.bookingSettings(user);
  }

  @Roles(...FIRM_MANAGERS)
  @Patch("booking-settings")
  saveBookingSettings(
    @CurrentUser() user: FirmUser,
    @Body({ schema: bookingSettingsSchema }) body: BookingSettingsInput,
  ): Promise<BookingSettingsDto> {
    return this.selling.saveBookingSettings(user, body);
  }
}
