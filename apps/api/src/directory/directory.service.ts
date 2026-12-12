import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  type DirectoryDto,
  type DirectoryQuery,
  type FirmCardDto,
  type FirmPageDto,
  type HomeDto,
  type LawyerCardDto,
  type LawyerPageDto,
  type PublicReviewDto,
  type PublicAreaDto,
  type SlotDto,
  type SlotsQuery,
  type TalkNowMinutes,
} from "@gal/shared";
import { toRegister } from "../rules/regulators.js";
import { AvailabilityService } from "../availability/availability.service.js";
import { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { addDays, fromLondon, toLondon } from "../rules/london-time.js";
import { GeoService } from "./geo.service.js";
import { PresenceService } from "./presence.service.js";

const PAGE_SIZE = 12;
const DEFAULT_MILES = 25;

/** Only these are ever shown to the public. */
export const listedFirm = { status: "approved" } satisfies Prisma.FirmWhereInput;
/**
 * In the marketplace (search, online lawyers, lawyer pages, talk now): a firm with an unpaid
 * invoice is left out until it pays. Its own page and booking link still work (PRD 5.8.7).
 */
export const marketFirm = { ...listedFirm, feesOverdue: false } satisfies Prisma.FirmWhereInput;
export const listedLawyer = {
  status: "approved",
  member: { removedAt: null },
} satisfies Prisma.LawyerProfileWhereInput;
/** A service nobody approved can deliver is not offered. */
export const listedService = {
  hidden: false,
  area: { blocked: false },
  lawyers: { some: { lawyer: listedLawyer } },
} satisfies Prisma.ServiceWhereInput;

const cardSelect = {
  id: true,
  slug: true,
  name: true,
  regulator: true,
  regulatorNumber: true,
  iaaLevel: true,
  iaaCategories: true,
  accountType: true,
  logoFileId: true,
  languages: true,
  bufferMinutes: true,
  windowDays: true,
  minNoticeMinutes: true,
  areas: {
    where: { area: { blocked: false } },
    select: { area: { select: { name: true } } },
    orderBy: { area: { sortOrder: "asc" } },
  },
  offices: { select: { town: true }, orderBy: { createdAt: "asc" } },
  services: {
    where: listedService,
    select: {
      durationMinutes: true,
      priceType: true,
      pricePence: true,
      lawyers: { where: { lawyer: listedLawyer }, select: { lawyerId: true } },
    },
  },
  talkNowPrices: { where: { enabled: true }, select: { minutes: true, pricePence: true } },
  lawyers: {
    where: listedLawyer,
    select: {
      id: true,
      photoFileId: true,
      member: { select: { user: { select: { name: true } } } },
    },
    orderBy: { createdAt: "asc" },
  },
} satisfies Prisma.FirmSelect;
type CardRow = Prisma.FirmGetPayload<{ select: typeof cardSelect }>;

export const lawyerSelect = {
  id: true,
  photoFileId: true,
  languages: true,
  regulator: true,
  regulatorNumber: true,
  iaaLevel: true,
  iaaCategories: true,
  member: { select: { user: { select: { name: true } } } },
  firm: { select: { slug: true, name: true, accountType: true } },
  areas: {
    where: { area: { blocked: false } },
    select: { area: { select: { name: true } } },
    orderBy: { area: { sortOrder: "asc" } },
  },
} satisfies Prisma.LawyerProfileSelect;
type LawyerRow = Prisma.LawyerProfileGetPayload<{ select: typeof lawyerSelect }>;

export const toLawyerCard = (lawyer: LawyerRow, online: Set<string>): LawyerCardDto => ({
  id: lawyer.id,
  name: lawyer.member.user.name,
  photoFileId: lawyer.photoFileId,
  firm: { slug: lawyer.firm.slug, name: lawyer.firm.name },
  individual: lawyer.firm.accountType === "individual",
  regulator: lawyer.regulator,
  iaaLevel: lawyer.iaaLevel,
  areas: lawyer.areas.map((link) => link.area.name),
  languages: lawyer.languages,
  online: online.has(lawyer.id),
});

/** What visitors see: only approved firms and approved lawyers, and only public fields. */
@Injectable()
export class DirectoryService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AvailabilityService) private readonly availability: AvailabilityService,
    @Inject(PresenceService) private readonly presence: PresenceService,
    @Inject(GeoService) private readonly geo: GeoService,
  ) {}

  private areas(): Promise<PublicAreaDto[]> {
    return this.db.areaOfLaw.findMany({
      where: { blocked: false },
      select: { name: true, slug: true, intro: true, crisis: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
  }

  async home(): Promise<HomeDto> {
    const online = await this.presence.onlineLawyerIds();
    const [onlineLawyers, firms, areas] = await Promise.all([
      this.db.lawyerProfile.count({
        where: { ...listedLawyer, id: { in: [...online] }, firm: marketFirm },
      }),
      this.db.firm.count({ where: marketFirm }),
      this.areas(),
    ]);
    return { onlineLawyers, firms, areas };
  }

  async area(slug: string): Promise<PublicAreaDto> {
    const area = await this.db.areaOfLaw.findFirst({
      where: { slug, blocked: false },
      select: { name: true, slug: true, intro: true, crisis: true },
    });
    if (!area) throw new NotFoundException("Area not found");
    return area;
  }

  /** Miles from a place to each firm's nearest office, worked out in the database. */
  private async milesByFirm(lat: number, lng: number): Promise<Map<string, number>> {
    const rows = await this.db.$queryRaw<{ firmId: string; miles: number }[]>(Prisma.sql`
      SELECT "firmId"::text AS "firmId",
             MIN(3959 * acos(LEAST(1, GREATEST(-1,
               cos(radians(${lat})) * cos(radians("lat")) * cos(radians("lng") - radians(${lng}))
               + sin(radians(${lat})) * sin(radians("lat"))
             ))))::float8 AS "miles"
      FROM "Office"
      WHERE "lat" IS NOT NULL AND "lng" IS NOT NULL
      GROUP BY "firmId"`);
    return new Map(rows.map((row) => [row.firmId, row.miles]));
  }

  private async card(
    firm: CardRow,
    online: Set<string>,
    miles: number | null,
    now: Date,
  ): Promise<FirmCardDto> {
    const prices = [
      ...firm.services.filter((s) => s.priceType !== "free").map((s) => s.pricePence),
      ...firm.talkNowPrices.map((price) => price.pricePence),
    ];
    const onlineCount = firm.lawyers.filter((lawyer) => online.has(lawyer.id)).length;

    // C-09: the next free appointments for the firm's shortest service. The card leads with the
    // first one when nobody is online, and shows a few as times to pick.
    let nextSlots: string[] = [];
    if (firm.services.length > 0) {
      const durationMinutes = Math.min(...firm.services.map((s) => s.durationMinutes));
      const delivering = new Set(
        firm.services
          .filter((s) => s.durationMinutes === durationMinutes)
          .flatMap((s) => s.lawyers.map((link) => link.lawyerId)),
      );
      const slots = await this.availability.nextSlots(
        {
          firm,
          durationMinutes,
          lawyerIds: firm.lawyers.map((lawyer) => lawyer.id).filter((id) => delivering.has(id)),
          now,
        },
        4,
      );
      nextSlots = slots.map((slot) => slot.start.toISOString());
    }
    const nextAvailable = onlineCount === 0 ? (nextSlots[0] ?? null) : null;

    return {
      slug: firm.slug,
      name: firm.name,
      regulator: firm.regulator,
      iaaLevel: firm.iaaLevel,
      individual: firm.accountType === "individual",
      logoFileId: firm.logoFileId,
      team: firm.lawyers
        .slice(0, 3)
        .map((lawyer) => ({ name: lawyer.member.user.name, photoFileId: lawyer.photoFileId })),
      areas: firm.areas.map((link) => link.area.name),
      languages: firm.languages,
      town: firm.offices[0]?.town ?? null,
      ...(await this.rating({ firmId: firm.id })),
      fromPence: prices.length > 0 ? Math.min(...prices) : null,
      online: onlineCount,
      nextAvailable,
      nextSlots,
      miles: miles === null ? null : Math.round(miles * 10) / 10,
    };
  }

  async directory(query: DirectoryQuery): Promise<DirectoryDto> {
    const now = new Date();
    const online = await this.presence.onlineLawyerIds();
    const place = query.near ? await this.geo.locate(query.near) : null;
    const miles = place ? await this.milesByFirm(place.lat, place.lng) : null;
    const within = query.miles ?? DEFAULT_MILES;
    const near = miles ? [...miles].filter(([, m]) => m <= within).map(([id]) => id) : null;

    const where: Prisma.FirmWhereInput = {
      ...marketFirm,
      ...(near ? { id: { in: near } } : {}),
      ...(query.area ? { areas: { some: { area: { slug: query.area, blocked: false } } } } : {}),
      ...(query.language ? { languages: { has: query.language } } : {}),
      ...(query.mode
        ? { services: { some: { ...listedService, modes: { has: query.mode } } } }
        : {}),
      ...(query.online ? { lawyers: { some: { ...listedLawyer, id: { in: [...online] } } } } : {}),
    };
    // Online status is not in the database, so the order is worked out here. Approved firms
    // number in the hundreds, and only ids and names are loaded for it.
    const matches = await this.db.firm.findMany({
      where,
      select: { id: true, name: true, lawyers: { where: listedLawyer, select: { id: true } } },
    });
    const onlineCount = (firm: (typeof matches)[number]) =>
      firm.lawyers.filter((lawyer) => online.has(lawyer.id)).length;
    matches.sort(
      (a, b) =>
        onlineCount(b) - onlineCount(a) ||
        (miles ? (miles.get(a.id) ?? 0) - (miles.get(b.id) ?? 0) : 0) ||
        a.name.localeCompare(b.name),
    );

    const pageIds = matches
      .slice((query.page - 1) * PAGE_SIZE, query.page * PAGE_SIZE)
      .map((firm) => firm.id);
    const rows = await this.db.firm.findMany({
      where: { id: { in: pageIds } },
      select: cardSelect,
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    const firms = await Promise.all(
      pageIds
        .map((id) => byId.get(id))
        .filter((row): row is CardRow => row !== undefined)
        .map((row) => this.card(row, online, miles?.get(row.id) ?? null, now)),
    );

    // Lawyers who can talk now lead the first page (C-02).
    const onlineLawyers =
      query.page === 1 && online.size > 0
        ? await this.db.lawyerProfile.findMany({
            where: {
              ...listedLawyer,
              id: { in: [...online] },
              firmId: { in: matches.map((firm) => firm.id) },
              ...(query.area ? { areas: { some: { area: { slug: query.area } } } } : {}),
              ...(query.language ? { languages: { has: query.language } } : {}),
            },
            select: lawyerSelect,
            take: PAGE_SIZE,
          })
        : [];

    return {
      onlineLawyers: onlineLawyers.map((lawyer) => toLawyerCard(lawyer, online)),
      firms,
      total: matches.length,
      page: query.page,
      pageSize: PAGE_SIZE,
      place: place?.label ?? null,
      placeNotFound: Boolean(query.near) && !place,
    };
  }

  async firm(slug: string): Promise<FirmPageDto> {
    const firm = await this.db.firm.findFirst({
      where: { slug, ...listedFirm },
      select: {
        ...cardSelect,
        about: true,
        website: true,
        phone: true,
        vatNote: true,
        offices: {
          select: { line1: true, line2: true, town: true, postcode: true },
          orderBy: { createdAt: "asc" },
        },
      },
    });
    if (!firm) throw new NotFoundException("Firm not found");
    const online = await this.presence.onlineLawyerIds();
    const [services, lawyers, card] = await Promise.all([
      this.db.service.findMany({
        where: { ...listedService, firmId: firm.id },
        include: {
          area: { select: { name: true, crisis: true } },
          lawyers: { where: { lawyer: listedLawyer }, select: { lawyerId: true } },
        },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      }),
      this.db.lawyerProfile.findMany({
        where: { ...listedLawyer, firmId: firm.id },
        select: lawyerSelect,
        orderBy: { createdAt: "asc" },
      }),
      this.card(firm, online, null, new Date()),
    ]);
    return {
      ...card,
      reviewList: await this.newestReviews({ firmId: firm.id }),
      about: firm.about,
      website: firm.website,
      phone: firm.phone,
      vatNote: firm.vatNote,
      accountType: firm.accountType,
      register: toRegister(
        { ...firm, number: firm.regulatorNumber },
        firm.accountType === "individual" ? "person" : "organisation",
      ),
      offices: firm.offices.map((office) => ({
        ...office,
        mapUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
          [firm.name, office.line1, office.town, office.postcode].join(", "),
        )}`,
      })),
      services: services.map((service) => ({
        id: service.id,
        name: service.name,
        area: service.area.name,
        description: service.description,
        durationMinutes: service.durationMinutes,
        modes: service.modes,
        priceType: service.priceType,
        pricePence: service.pricePence,
        depositPence: service.depositPence,
        included: service.included,
        notIncluded: service.notIncluded,
        keyStages: service.keyStages,
        timescale: service.timescale,
        vatNote: service.vatNote,
        lawyerIds: service.lawyers.map((link) => link.lawyerId),
        crisis: service.area.crisis,
      })),
      talkNow: firm.talkNowPrices
        .map((price) => ({
          minutes: price.minutes as TalkNowMinutes,
          pricePence: price.pricePence,
        }))
        .sort((a, b) => a.minutes - b.minutes),
      lawyers: lawyers.map((lawyer) => toLawyerCard(lawyer, online)),
    };
  }

  private async rating(where: { firmId: string } | { lawyerId: string }) {
    const { _avg, _count } = await this.db.review.aggregate({
      where,
      _avg: { rating: true },
      _count: true,
    });
    return {
      rating: _avg.rating === null ? null : Math.round(_avg.rating * 10) / 10,
      reviews: _count,
    };
  }

  /** The client's name is left out on purpose. */
  private async newestReviews(
    where: { firmId: string } | { lawyerId: string },
  ): Promise<PublicReviewDto[]> {
    const reviews = await this.db.review.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { rating: true, comment: true, createdAt: true, lawyerId: true },
    });
    const lawyers = await this.db.lawyerProfile.findMany({
      where: { id: { in: [...new Set(reviews.map((review) => review.lawyerId))] } },
      select: { id: true, member: { select: { user: { select: { name: true } } } } },
    });
    const names = new Map(lawyers.map((lawyer) => [lawyer.id, lawyer.member.user.name]));
    return reviews.map((review) => ({
      rating: review.rating,
      comment: review.comment,
      at: review.createdAt.toISOString(),
      lawyerName: names.get(review.lawyerId) ?? "",
    }));
  }

  async lawyer(id: string): Promise<LawyerPageDto> {
    const lawyer = await this.db.lawyerProfile.findFirst({
      where: { id, ...listedLawyer, firm: marketFirm },
      select: lawyerSelect,
    });
    if (!lawyer) throw new NotFoundException("Lawyer not found");
    const [online, services] = await Promise.all([
      this.presence.onlineLawyerIds(),
      this.db.service.findMany({
        where: { ...listedService, lawyers: { some: { lawyerId: id } } },
        select: { id: true, name: true, durationMinutes: true, pricePence: true, priceType: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      }),
    ]);
    return {
      ...toLawyerCard(lawyer, online),
      ...(await this.rating({ lawyerId: id })),
      reviewList: await this.newestReviews({ lawyerId: id }),
      register: toRegister({ ...lawyer, number: lawyer.regulatorNumber }, "person"),
      services,
    };
  }

  /** Free slots for one service of one firm (PRD W5). No lawyer given = any lawyer. */
  async slots(slug: string, query: SlotsQuery): Promise<SlotDto[]> {
    const service = await this.db.service.findFirst({
      where: { ...listedService, id: query.serviceId, firm: { slug, ...listedFirm } },
      select: {
        durationMinutes: true,
        firm: { select: { bufferMinutes: true, windowDays: true, minNoticeMinutes: true } },
        lawyers: {
          where: { lawyer: listedLawyer },
          select: { lawyerId: true },
          orderBy: { lawyer: { createdAt: "asc" } },
        },
      },
    });
    if (!service) throw new NotFoundException("Service not found");
    let lawyerIds = service.lawyers.map((link) => link.lawyerId);
    if (query.lawyerId) {
      if (!lawyerIds.includes(query.lawyerId)) throw new NotFoundException("Lawyer not found");
      lawyerIds = [query.lawyerId];
    }
    const now = new Date();
    const today = toLondon(now).date;
    const first = query.from && query.from > today ? query.from : today;
    const slots = await this.availability.slots({
      firm: service.firm,
      durationMinutes: service.durationMinutes,
      lawyerIds,
      from: fromLondon(first),
      to: fromLondon(addDays(first, query.days)),
      now,
    });
    return slots.map((slot) => ({
      start: slot.start.toISOString(),
      end: slot.end.toISOString(),
      lawyerId: slot.lawyerId,
    }));
  }
}
