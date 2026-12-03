import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  type BookingSettingsDto,
  type BookingSettingsInput,
  type FirmLawyerDto,
  type ServiceDto,
  type ServiceInput,
  type ServicesDto,
  TALK_NOW_MINUTES,
  type TalkNowPricesDto,
  type TalkNowPricesInput,
} from "@gal/shared";
import type { FirmUser } from "../common/decorators.js";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { SettingsService } from "../settings/settings.service.js";

const serviceInclude = {
  area: { select: { id: true, name: true } },
  lawyers: { select: { lawyerId: true } },
} satisfies Prisma.ServiceInclude;
type ServiceRow = Prisma.ServiceGetPayload<{ include: typeof serviceInclude }>;

const toServiceDto = (service: ServiceRow): ServiceDto => ({
  id: service.id,
  name: service.name,
  area: service.area,
  description: service.description,
  durationMinutes: service.durationMinutes,
  modes: service.modes,
  priceType: service.priceType,
  pricePence: service.pricePence,
  depositPence: service.depositPence,
  lawyerIds: service.lawyers.map((link) => link.lawyerId),
  included: service.included,
  notIncluded: service.notIncluded,
  keyStages: service.keyStages,
  timescale: service.timescale,
  vatNote: service.vatNote,
  hidden: service.hidden,
});

const pounds = (pence: number): string => `£${(pence / 100).toFixed(pence % 100 === 0 ? 0 : 2)}`;

/** What a firm sells: services (P-10), talk-now prices (P-11) and booking settings (P-14). */
@Injectable()
export class SellingService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  /** The firm's lawyers who have not been removed. */
  async lawyers(firmId: string): Promise<FirmLawyerDto[]> {
    const lawyers = await this.db.lawyerProfile.findMany({
      where: { firmId, member: { removedAt: null } },
      select: { id: true, status: true, member: { select: { user: { select: { name: true } } } } },
      orderBy: { createdAt: "asc" },
    });
    return lawyers.map((lawyer) => ({
      id: lawyer.id,
      name: lawyer.member.user.name,
      status: lawyer.status,
    }));
  }

  async services(user: FirmUser): Promise<ServicesDto> {
    const [services, lawyers, areas, limits] = await Promise.all([
      this.db.service.findMany({
        where: { firmId: user.firmId },
        include: serviceInclude,
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      }),
      this.lawyers(user.firmId),
      this.db.firmArea.findMany({
        where: { firmId: user.firmId, area: { blocked: false } },
        select: { area: { select: { id: true, name: true } } },
        orderBy: { area: { sortOrder: "asc" } },
      }),
      this.settings.priceLimits(),
    ]);
    return {
      services: services.map(toServiceDto),
      lawyers,
      areas: areas.map((link) => link.area),
      limits,
    };
  }

  /** Price, area and lawyers are checked here: the browser's word is never taken (PRD 5). */
  private async check(firmId: string, input: ServiceInput): Promise<string[]> {
    if (input.priceType !== "free") {
      const { minPence, maxPence } = await this.settings.priceLimits();
      if (input.pricePence < minPence || input.pricePence > maxPence) {
        throw new UnprocessableEntityException({
          message: "Some fields need fixing",
          fields: [
            {
              field: "pricePence",
              message: `The price must be between ${pounds(minPence)} and ${pounds(maxPence)}`,
            },
          ],
        });
      }
    }
    const area = await this.db.firmArea.findFirst({
      where: { firmId, areaId: input.areaId, area: { blocked: false } },
      select: { areaId: true },
    });
    if (!area) throw new BadRequestException("Pick one of your firm's areas of law");

    const lawyerIds = [...new Set(input.lawyerIds)];
    const mine = await this.db.lawyerProfile.count({
      where: { id: { in: lawyerIds }, firmId, member: { removedAt: null } },
    });
    if (mine !== lawyerIds.length) {
      throw new BadRequestException("One of the lawyers is not in your firm");
    }
    return lawyerIds;
  }

  async createService(user: FirmUser, input: ServiceInput): Promise<ServiceDto> {
    const lawyerIds = await this.check(user.firmId, input);
    const { lawyerIds: _ids, ...data } = input;
    const last = await this.db.service.aggregate({
      where: { firmId: user.firmId },
      _max: { sortOrder: true },
    });
    const service = await this.db.service.create({
      data: {
        ...data,
        firmId: user.firmId,
        sortOrder: (last._max.sortOrder ?? 0) + 1,
        lawyers: { create: lawyerIds.map((lawyerId) => ({ lawyerId })) },
      },
      include: serviceInclude,
    });
    return toServiceDto(service);
  }

  async updateService(user: FirmUser, id: string, input: ServiceInput): Promise<ServiceDto> {
    // Looked up by firm as well as id: another firm's service is simply not found.
    const existing = await this.db.service.findFirst({
      where: { id, firmId: user.firmId },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException("Service not found");
    const lawyerIds = await this.check(user.firmId, input);
    const { lawyerIds: _ids, ...data } = input;
    const service = await this.db.service.update({
      where: { id },
      data: {
        ...data,
        lawyers: { deleteMany: {}, create: lawyerIds.map((lawyerId) => ({ lawyerId })) },
      },
      include: serviceInclude,
    });
    return toServiceDto(service);
  }

  async orderServices(user: FirmUser, ids: string[]): Promise<void> {
    await this.db.$transaction(
      ids.map((id, index) =>
        this.db.service.updateMany({
          where: { id, firmId: user.firmId },
          data: { sortOrder: index + 1 },
        }),
      ),
    );
  }

  async talkNowPrices(user: FirmUser): Promise<TalkNowPricesDto> {
    const [rows, limits] = await Promise.all([
      this.db.talkNowPrice.findMany({ where: { firmId: user.firmId } }),
      this.settings.priceLimits(),
    ]);
    return {
      prices: TALK_NOW_MINUTES.map((minutes) => {
        const row = rows.find((price) => price.minutes === minutes);
        return { minutes, enabled: row?.enabled ?? false, pricePence: row?.pricePence ?? 0 };
      }),
      limits,
    };
  }

  async saveTalkNowPrices(user: FirmUser, input: TalkNowPricesInput): Promise<TalkNowPricesDto> {
    const { minPence, maxPence } = await this.settings.priceLimits();
    const fields = input.prices.flatMap((price, index) => {
      // A block that is switched off keeps whatever price was typed; it is not for sale.
      if (!price.enabled) return [];
      const ok =
        price.pricePence > 0 && price.pricePence >= minPence && price.pricePence <= maxPence;
      return ok
        ? []
        : [
            {
              field: `prices.${index}.pricePence`,
              message: `Enter a price above £0, between ${pounds(minPence)} and ${pounds(maxPence)}`,
            },
          ];
    });
    if (fields.length > 0) {
      throw new UnprocessableEntityException({ message: "Some fields need fixing", fields });
    }
    await this.db.$transaction(
      input.prices.map((price) =>
        this.db.talkNowPrice.upsert({
          where: { firmId_minutes: { firmId: user.firmId, minutes: price.minutes } },
          create: { ...price, firmId: user.firmId },
          update: { enabled: price.enabled, pricePence: price.pricePence },
        }),
      ),
    );
    return this.talkNowPrices(user);
  }

  async bookingSettings(user: FirmUser): Promise<BookingSettingsDto> {
    const firm = await this.db.firm.findUniqueOrThrow({
      where: { id: user.firmId },
      select: { cutoffHours: true, bufferMinutes: true, windowDays: true, minNoticeMinutes: true },
    });
    return {
      cutoffHours: firm.cutoffHours,
      bufferMinutes: firm.bufferMinutes,
      windowDays: firm.windowDays,
      minNoticeHours: Math.round(firm.minNoticeMinutes / 60),
    };
  }

  async saveBookingSettings(
    user: FirmUser,
    input: BookingSettingsInput,
  ): Promise<BookingSettingsDto> {
    const { minNoticeHours, ...rest } = input;
    await this.db.firm.update({
      where: { id: user.firmId },
      data: { ...rest, minNoticeMinutes: minNoticeHours * 60 },
    });
    return this.bookingSettings(user);
  }
}
