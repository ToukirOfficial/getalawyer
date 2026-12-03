import { createHmac, timingSafeEqual } from "node:crypto";
import { BadRequestException, Inject, Injectable, Logger } from "@nestjs/common";
import { APP_CONFIG, type AppConfig } from "../config.js";

const API = "https://api.daily.co/v1";

export interface DailyEvent {
  id: string;
  type: string;
  payload: { room?: string; user_id?: string; joined_at?: number; duration?: number };
}

/**
 * The video service (S-09), over plain fetch. With no key every call is a stand-in, so the
 * rest of the app works locally without video. Calls are never recorded.
 */
@Injectable()
export class DailyService {
  private readonly logger = new Logger("Daily");

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  /** False = no video service is connected (local and tests only). */
  get enabled(): boolean {
    return this.config.dailyApiKey !== null;
  }

  /** True = Daily tells us who joined. False = we ask Daily (it cannot reach a local machine). */
  get webhooks(): boolean {
    return this.config.dailyWebhookSecret !== null;
  }

  private async call<T>(method: string, path: string, body?: object): Promise<T> {
    const response = await fetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.config.dailyApiKey}`,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new Error(`Daily ${method} ${path} answered ${response.status}: ${text.slice(0, 200)}`);
    }
    return (await response.json()) as T;
  }

  /**
   * A private room that opens and closes with the appointment and puts everyone out at the
   * end time. Asking twice is fine: the room that is already there is returned.
   */
  async ensureRoom(name: string, opensAt: Date, endsAt: Date): Promise<string> {
    try {
      const room = await this.call<{ url: string }>("POST", "/rooms", {
        name,
        privacy: "private",
        properties: {
          nbf: Math.floor(opensAt.getTime() / 1000),
          exp: Math.floor(endsAt.getTime() / 1000),
          eject_at_room_exp: true,
          max_participants: 4,
          enable_prejoin_ui: false,
          enable_chat: false,
          enable_screenshare: false,
        },
      });
      return room.url;
    } catch (error) {
      const room = await this.call<{ url: string }>("GET", `/rooms/${name}`).catch(() => null);
      if (!room) throw error;
      return room.url;
    }
  }

  /** A key to one room for one person, useless after the end time. */
  async joinToken(input: {
    room: string;
    who: "client" | "lawyer";
    name: string;
    opensAt: Date;
    endsAt: Date;
  }): Promise<string> {
    const { token } = await this.call<{ token: string }>("POST", "/meeting-tokens", {
      properties: {
        room_name: input.room,
        user_id: input.who,
        user_name: input.name,
        is_owner: false,
        nbf: Math.floor(input.opensAt.getTime() / 1000),
        exp: Math.floor(input.endsAt.getTime() / 1000),
        eject_at_token_exp: true,
        enable_screenshare: false,
      },
    });
    return token;
  }

  /** Who is in the room right now, by the id we put in their token. */
  async present(room: string): Promise<Set<string>> {
    const { data } = await this.call<{ data: { userId?: string }[] }>(
      "GET",
      `/rooms/${room}/presence`,
    );
    return new Set(data.map((one) => one.userId).filter((id): id is string => Boolean(id)));
  }

  async deleteRoom(name: string): Promise<void> {
    await this.call("DELETE", `/rooms/${name}`).catch((error: unknown) =>
      this.logger.warn(`Room ${name} was not deleted: ${(error as Error).message}`),
    );
  }

  /**
   * Checks Daily's signature (HMAC-SHA256 of "timestamp.body" with the base64 secret) on the
   * exact bytes received. Returns null for Daily's test call when the webhook is created.
   */
  webhookEvent(
    rawBody: Buffer | undefined,
    signature: string | undefined,
    timestamp: string | undefined,
  ): DailyEvent | null {
    const secret = this.config.dailyWebhookSecret;
    if (!secret || !rawBody || !signature || !timestamp) {
      throw new BadRequestException("Webhook not accepted");
    }
    const expected = createHmac("sha256", Buffer.from(secret, "base64"))
      .update(`${timestamp}.${rawBody.toString("utf8")}`)
      .digest();
    const given = Buffer.from(signature, "base64");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new BadRequestException("Webhook not accepted");
    }
    let event: Partial<DailyEvent>;
    try {
      event = JSON.parse(rawBody.toString("utf8")) as Partial<DailyEvent>;
    } catch {
      throw new BadRequestException("Webhook not accepted");
    }
    if (typeof event.id !== "string" || typeof event.type !== "string") return null;
    return { id: event.id, type: event.type, payload: event.payload ?? {} };
  }
}
