import { Controller, Get, Inject, Param, Query } from "@nestjs/common";
import {
  type DirectoryDto,
  type DirectoryQuery,
  directoryQuerySchema,
  type FirmPageDto,
  type HomeDto,
  type IdParam,
  idParamSchema,
  type LawyerPageDto,
  type PublicAreaDto,
  type SlotDto,
  type SlotsQuery,
  slotsQuerySchema,
  type SlugParam,
  slugParamSchema,
} from "@gal/shared";
import { Public } from "../common/decorators.js";
import { DirectoryService } from "./directory.service.js";

/** The public website's data. Read-only, no login, public fields only. */
@Controller("public")
export class DirectoryController {
  constructor(@Inject(DirectoryService) private readonly directoryService: DirectoryService) {}

  @Public()
  @Get("home")
  home(): Promise<HomeDto> {
    return this.directoryService.home();
  }

  @Public()
  @Get("directory")
  directory(@Query({ schema: directoryQuerySchema }) query: DirectoryQuery): Promise<DirectoryDto> {
    return this.directoryService.directory(query);
  }

  @Public()
  @Get("areas/:slug")
  area(@Param({ schema: slugParamSchema }) p: SlugParam): Promise<PublicAreaDto> {
    return this.directoryService.area(p.slug);
  }

  @Public()
  @Get("firms/:slug")
  firm(@Param({ schema: slugParamSchema }) p: SlugParam): Promise<FirmPageDto> {
    return this.directoryService.firm(p.slug);
  }

  @Public()
  @Get("firms/:slug/slots")
  slots(
    @Param({ schema: slugParamSchema }) p: SlugParam,
    @Query({ schema: slotsQuerySchema }) query: SlotsQuery,
  ): Promise<SlotDto[]> {
    return this.directoryService.slots(p.slug, query);
  }

  @Public()
  @Get("lawyers/:id")
  lawyer(@Param({ schema: idParamSchema }) p: IdParam): Promise<LawyerPageDto> {
    return this.directoryService.lawyer(p.id);
  }
}
