import { Inject, Injectable, Logger } from "@nestjs/common";
import { APP_CONFIG, type AppConfig } from "../config.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { QueueService } from "../queue/queue.service.js";

export interface Place {
  lat: number;
  lng: number;
  /** How the place is shown back to the visitor. */
  label: string;
}

const LOOKUP = "https://api.postcodes.io";
const POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/;
const OUTCODE = /^[A-Z]{1,2}\d[A-Z\d]?$/;
const CACHE_SIZE = 500;

interface LookupResult {
  latitude: number | null;
  longitude: number | null;
  postcode?: string;
  outcode?: string;
  name_1?: string;
}

/**
 * Turns a postcode or town into a map position with the free postcodes.io look-up.
 * Only the postcode or town is sent, never anything about the visitor.
 */
@Injectable()
export class GeoService {
  private readonly logger = new Logger("Geo");
  private readonly cache = new Map<string, Place | null>();

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(QueueService) private readonly queue: QueueService,
  ) {
    this.queue.register("offices.locate", (data) => this.locateOffices(data as { firmId: string }));
  }

  private async ask(path: string): Promise<LookupResult | null> {
    const response = await fetch(`${LOOKUP}${path}`, { signal: AbortSignal.timeout(4000) });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Postcode look-up answered ${response.status}`);
    const body = (await response.json()) as { result: LookupResult | LookupResult[] | null };
    const result = Array.isArray(body.result) ? body.result[0] : body.result;
    return result ?? null;
  }

  /** Null when the place is not found, or the look-up is switched off or not answering. */
  async locate(text: string): Promise<Place | null> {
    const key = text.trim().toUpperCase().replace(/\s+/g, " ");
    if (!this.config.postcodeLookup || key.length < 2) return null;
    const cached = this.cache.get(key);
    if (cached !== undefined) return cached;

    let place: Place | null = null;
    try {
      const result = POSTCODE.test(key)
        ? await this.ask(`/postcodes/${encodeURIComponent(key)}`)
        : OUTCODE.test(key)
          ? await this.ask(`/outcodes/${encodeURIComponent(key)}`)
          : await this.ask(`/places?limit=1&q=${encodeURIComponent(key)}`);
      if (result && result.latitude !== null && result.longitude !== null) {
        place = {
          lat: result.latitude,
          lng: result.longitude,
          // A town answers with its own name; a postcode with its tidy form.
          label: result.name_1 ?? result.postcode ?? result.outcode ?? text.trim(),
        };
      }
    } catch (error) {
      // Not cached: the next search tries again.
      this.logger.warn(`Postcode look-up failed: ${(error as Error).message}`);
      return null;
    }
    if (this.cache.size >= CACHE_SIZE) this.cache.clear();
    this.cache.set(key, place);
    return place;
  }

  /** Queue job: fills in the map position of a firm's offices that do not have one yet. */
  private async locateOffices({ firmId }: { firmId: string }): Promise<void> {
    const offices = await this.db.office.findMany({
      where: { firmId, lat: null },
      select: { id: true, postcode: true },
    });
    for (const office of offices) {
      const place = await this.locate(office.postcode);
      if (place) {
        await this.db.office.update({
          where: { id: office.id },
          data: { lat: place.lat, lng: place.lng },
        });
      }
    }
  }
}
