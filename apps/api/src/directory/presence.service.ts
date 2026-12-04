import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import type { PresenceStatus } from "@gal/shared";
import { Redis } from "ioredis";
import { APP_CONFIG, type AppConfig } from "../config.js";
import { type PresenceEntry, presenceStatus } from "../rules/talk-now.js";

const KEY = "gal:presence";

/**
 * Which lawyers can take a call right now (PRD 5.3, S-03). Kept in Redis, one entry per
 * lawyer who is online or busy; offline is simply no entry. Tests (no Redis) use memory.
 */
@Injectable()
export class PresenceService implements OnModuleDestroy {
  private readonly redis: Redis | null;
  private readonly memory = new Map<string, string>();

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.redis = config.redisUrl ? new Redis(config.redisUrl, { lazyConnect: false }) : null;
  }

  async onModuleDestroy(): Promise<void> {
    await this.redis?.quit().catch(() => undefined);
  }

  private async read(lawyerId: string): Promise<PresenceEntry | null> {
    const raw = this.redis ? await this.redis.hget(KEY, lawyerId) : this.memory.get(lawyerId);
    return raw ? (JSON.parse(raw) as PresenceEntry) : null;
  }

  private async write(lawyerId: string, entry: PresenceEntry | null): Promise<void> {
    if (!entry) {
      if (this.redis) await this.redis.hdel(KEY, lawyerId);
      else this.memory.delete(lawyerId);
      return;
    }
    const raw = JSON.stringify(entry);
    if (this.redis) await this.redis.hset(KEY, lawyerId, raw);
    else this.memory.set(lawyerId, raw);
  }

  private async all(): Promise<Map<string, PresenceEntry>> {
    const raw = this.redis ? await this.redis.hgetall(KEY) : Object.fromEntries(this.memory);
    return new Map(
      Object.entries(raw).map(([id, value]) => [id, JSON.parse(value) as PresenceEntry]),
    );
  }

  async status(lawyerId: string, now = Date.now()): Promise<PresenceStatus> {
    return presenceStatus(await this.read(lawyerId), now);
  }

  async onlineLawyerIds(now = Date.now()): Promise<Set<string>> {
    const online = new Set<string>();
    for (const [id, entry] of await this.all()) {
      if (presenceStatus(entry, now) === "online") online.add(id);
    }
    return online;
  }

  async goOnline(lawyerId: string): Promise<void> {
    // The switch never frees a lawyer who has a request or a call in hand.
    if ((await this.read(lawyerId))?.status === "busy") return;
    await this.write(lawyerId, { status: "online", seenAt: Date.now() });
  }

  async goOffline(lawyerId: string): Promise<void> {
    await this.write(lawyerId, null);
  }

  /** The lawyer's app is open. Changes nothing for someone who is offline. */
  async beat(lawyerId: string): Promise<void> {
    const entry = await this.read(lawyerId);
    if (entry) await this.write(lawyerId, { ...entry, seenAt: Date.now() });
  }

  /**
   * A request has arrived: online becomes busy. False = the lawyer was not online, so the
   * request must not be made. Callers hold the lawyer's database lock, so two cannot win.
   */
  async claim(lawyerId: string): Promise<boolean> {
    const entry = await this.read(lawyerId);
    if (presenceStatus(entry, Date.now()) !== "online") return false;
    await this.write(lawyerId, { status: "busy", seenAt: Date.now() });
    return true;
  }

  /** The request or call is over: busy goes back to online. */
  async release(lawyerId: string): Promise<void> {
    if ((await this.read(lawyerId))?.status !== "busy") return;
    await this.write(lawyerId, { status: "online", seenAt: Date.now() });
  }

  /** Drops lawyers whose app has been closed for 15 minutes. Returns who went offline. */
  async sweep(now = Date.now()): Promise<string[]> {
    const gone: string[] = [];
    for (const [id, entry] of await this.all()) {
      if (presenceStatus(entry, now) !== "offline") continue;
      await this.write(id, null);
      gone.push(id);
    }
    return gone;
  }

  async busyLawyerIds(): Promise<string[]> {
    return [...(await this.all())].filter(([, entry]) => entry.status === "busy").map(([id]) => id);
  }

  /** Seed only: nobody is online in a fresh set of demo data. */
  async clear(): Promise<void> {
    if (this.redis) await this.redis.del(KEY);
    else this.memory.clear();
  }

  /** Tests only: pretend the app was last seen at another moment. */
  async setSeenAt(lawyerId: string, seenAt: number): Promise<void> {
    const entry = await this.read(lawyerId);
    if (entry) await this.write(lawyerId, { ...entry, seenAt });
  }
}
