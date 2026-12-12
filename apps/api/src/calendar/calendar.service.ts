import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import {
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  type CalendarCallbackQuery,
  type CalendarProvider,
  type CalendarStatusDto,
  type LawyerCalendarDto,
  SERVICE_MODE_LABELS,
} from "@gal/shared";
import { jwtVerify, SignJWT } from "jose";
import { AuditService } from "../common/audit.service.js";
import type { FirmUser } from "../common/decorators.js";
import { APP_CONFIG, type AppConfig } from "../config.js";
import type { CalendarConnection } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { QueueService } from "../queue/queue.service.js";
import type { Span } from "../rules/slots.js";
import {
  CalendarAuthError,
  type CalendarClient,
  GoogleCalendar,
  OutlookCalendar,
  StandInCalendar,
} from "./providers.js";

/** How far ahead busy times are read. Bookings further out are rare; they are checked then. */
const BUSY_DAYS = 90;
const STATE_ISSUER = "getalawyer-calendar";
const DAY_MS = 86_400_000;

const isManager = (user: FirmUser) => user.role === "owner" || user.role === "firm_admin";

/**
 * P-13, S-13: a lawyer links their Google or Outlook calendar. Busy times there block slots,
 * and each booking is written into it. Busy times are read every 10 minutes and kept here, so
 * the slot rule never waits on Google or Microsoft.
 */
@Injectable()
export class CalendarService implements OnModuleInit {
  private readonly logger = new Logger("Calendar");
  private readonly key: Buffer;

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(QueueService) private readonly queue: QueueService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    // Tokens are stored encrypted with a key worked out from the server's secret.
    this.key = createHash("sha256")
      .update(Buffer.from(config.jwtSecret))
      .update("calendar-tokens")
      .digest();
  }

  onModuleInit(): void {
    this.queue.register("calendar.refresh", () => this.refreshAll());
    this.queue.register("calendar.events", () => this.writeAll());
    this.queue.register("calendar.sync", async (data) => {
      await this.sync((data as { connectionId: string }).connectionId, true);
    });
    this.queue.every("calendar.refresh", 10);
    this.queue.every("calendar.events", 2);
  }

  // ── Who can do what ────────────────────────────────────────────────────────────────────────

  private client(provider: CalendarProvider): CalendarClient | null {
    const app = this.config[provider];
    if (app) return provider === "google" ? new GoogleCalendar(app) : new OutlookCalendar(app);
    return this.config.isProduction ? null : new StandInCalendar(provider);
  }

  private redirectUri(): string {
    return `${this.config.publicUrl}/api/portal/calendar/callback`;
  }

  async status(user: FirmUser): Promise<CalendarStatusDto> {
    const connection = user.lawyerId
      ? await this.db.calendarConnection.findUnique({ where: { lawyerId: user.lawyerId } })
      : null;
    return {
      connection: connection && {
        provider: connection.provider,
        accountEmail: connection.accountEmail,
        syncedAt: connection.syncedAt?.toISOString() ?? null,
        lastError: connection.lastError,
      },
      standIn: !this.config.isProduction && (!this.config.google || !this.config.microsoft),
    };
  }

  /** Owner and firm admin see which of their lawyers have a calendar linked. */
  async team(user: FirmUser): Promise<LawyerCalendarDto[]> {
    if (!isManager(user)) throw new ForbiddenException("Only the firm's managers see this");
    const lawyers = await this.db.lawyerProfile.findMany({
      where: { firmId: user.firmId, member: { removedAt: null } },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        member: { select: { user: { select: { name: true } } } },
        calendar: { select: { provider: true, syncedAt: true, lastError: true } },
      },
    });
    return lawyers.map((lawyer) => ({
      lawyerId: lawyer.id,
      name: lawyer.member.user.name,
      provider: lawyer.calendar?.provider ?? null,
      syncedAt: lawyer.calendar?.syncedAt?.toISOString() ?? null,
      lastError: lawyer.calendar?.lastError ?? null,
    }));
  }

  /**
   * Step 1 of linking: where to send the browser. Only the lawyer links their own calendar,
   * as they are the one signing in to Google or Microsoft.
   */
  async connect(user: FirmUser, provider: CalendarProvider): Promise<{ url: string }> {
    if (!user.lawyerId) {
      throw new ForbiddenException("Only lawyers link a calendar. Add your lawyer details first.");
    }
    const client = this.client(provider);
    if (!client) throw new UnprocessableEntityException("This calendar cannot be linked yet");
    const state = await new SignJWT({ lid: user.lawyerId, p: provider, sid: user.sessionId })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(user.id)
      .setIssuer(STATE_ISSUER)
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(this.config.jwtSecret);
    return { url: client.authUrl(this.redirectUri(), state) };
  }

  /** Step 2: Google or Microsoft send the browser back here. Returns where to go next. */
  async callback(user: FirmUser, query: CalendarCallbackQuery): Promise<string> {
    const done = (result: string) => `/portal/availability?calendar=${result}`;
    let claims: { sub?: string; lid?: unknown; p?: unknown; sid?: unknown };
    try {
      ({ payload: claims } = await jwtVerify(query.state, this.config.jwtSecret, {
        issuer: STATE_ISSUER,
        algorithms: ["HS256"],
      }));
    } catch {
      return done("expired");
    }
    // The link must come back to the same person and the same login that started it.
    if (claims.sub !== user.id || claims.sid !== user.sessionId || claims.lid !== user.lawyerId) {
      return done("error");
    }
    if (query.error || !query.code) return done("cancelled");
    const provider = claims.p as CalendarProvider;
    const client = this.client(provider);
    if (!client || !user.lawyerId) return done("error");
    try {
      const tokens = await client.exchange(query.code, this.redirectUri());
      const accountEmail = await client.accountEmail(tokens.accessToken);
      const data = {
        provider,
        accountEmail,
        accessToken: this.seal(tokens.accessToken),
        refreshToken: this.seal(tokens.refreshToken ?? ""),
        tokenExpiresAt: tokens.expiresAt,
        syncedAt: null,
        lastError: null,
      };
      // Linking a different calendar starts again: old busy times and event links go.
      await this.db.calendarConnection.deleteMany({ where: { lawyerId: user.lawyerId } });
      const connection = await this.db.calendarConnection.create({
        data: { ...data, firmId: user.firmId, lawyerId: user.lawyerId },
      });
      await this.audit.log({
        actor: user,
        action: "calendar.linked",
        entity: "CalendarConnection",
        entityId: connection.id,
        firmId: user.firmId,
        after: { provider },
      });
      await this.queue.add("calendar.sync", { connectionId: connection.id });
      return done("connected");
    } catch (error) {
      this.logger.error(`Linking a ${provider} calendar failed: ${(error as Error).message}`);
      return done("error");
    }
  }

  /** The lawyer, or a manager for any lawyer in the firm, unlinks a calendar. */
  async disconnect(user: FirmUser, lawyerId: string): Promise<void> {
    if (!isManager(user) && user.lawyerId !== lawyerId) {
      throw new ForbiddenException("You can only unlink your own calendar");
    }
    const connection = await this.db.calendarConnection.findFirst({
      where: { lawyerId, firmId: user.firmId },
    });
    if (!connection) throw new NotFoundException("No calendar is linked");
    await this.db.calendarConnection.delete({ where: { id: connection.id } });
    await this.audit.log({
      actor: user,
      action: "calendar.unlinked",
      entity: "CalendarConnection",
      entityId: connection.id,
      firmId: user.firmId,
      after: { provider: connection.provider },
    });
  }

  // ── Busy times for the slot rule ─────────────────────────────────────────────────────────

  async busyFor(lawyerIds: string[], from: Date, to: Date): Promise<Map<string, Span[]>> {
    const rows = await this.db.calendarBusy.findMany({
      where: { lawyerId: { in: lawyerIds }, startsAt: { lt: to }, endsAt: { gt: from } },
      select: { lawyerId: true, startsAt: true, endsAt: true },
    });
    const byLawyer = new Map<string, Span[]>();
    for (const row of rows) {
      const list = byLawyer.get(row.lawyerId) ?? [];
      list.push({ start: row.startsAt, end: row.endsAt });
      byLawyer.set(row.lawyerId, list);
    }
    return byLawyer;
  }

  // ── Jobs ─────────────────────────────────────────────────────────────────────────────────

  async refreshAll(): Promise<void> {
    const connections = await this.db.calendarConnection.findMany({ select: { id: true } });
    for (const { id } of connections) await this.sync(id, true);
  }

  async writeAll(): Promise<void> {
    const connections = await this.db.calendarConnection.findMany({
      where: { lastError: null },
      select: { id: true },
    });
    for (const { id } of connections) await this.sync(id, false);
  }

  /** Public for tests. Reads busy times (when asked) and writes or removes booking events. */
  async sync(connectionId: string, readBusy: boolean): Promise<void> {
    const connection = await this.db.calendarConnection.findUnique({ where: { id: connectionId } });
    if (!connection) return;
    const client = this.client(connection.provider);
    if (!client) return;
    try {
      const token = await this.accessToken(connection, client);
      await this.writeEvents(connection, client, token);
      if (readBusy) await this.readBusy(connection, client, token);
      if (connection.lastError) {
        await this.db.calendarConnection.update({
          where: { id: connection.id },
          data: { lastError: null },
        });
      }
    } catch (error) {
      const message =
        error instanceof CalendarAuthError
          ? "The link to this calendar has expired. Link it again."
          : "We could not reach this calendar. We will keep trying.";
      this.logger.error(`Calendar ${connection.id}: ${(error as Error).message}`);
      await this.db.calendarConnection.update({
        where: { id: connection.id },
        data: { lastError: message },
      });
    }
  }

  private async accessToken(
    connection: CalendarConnection,
    client: CalendarClient,
  ): Promise<string> {
    if (connection.tokenExpiresAt > new Date()) return this.open(connection.accessToken);
    const tokens = await client.refresh(this.open(connection.refreshToken));
    await this.db.calendarConnection.update({
      where: { id: connection.id },
      data: {
        accessToken: this.seal(tokens.accessToken),
        tokenExpiresAt: tokens.expiresAt,
        ...(tokens.refreshToken ? { refreshToken: this.seal(tokens.refreshToken) } : {}),
      },
    });
    return tokens.accessToken;
  }

  private async readBusy(
    connection: CalendarConnection,
    client: CalendarClient,
    token: string,
  ): Promise<void> {
    const from = new Date(Date.now() - DAY_MS);
    const to = new Date(Date.now() + BUSY_DAYS * DAY_MS);
    const [events, ours] = await Promise.all([
      client.busy(token, from, to),
      this.db.calendarEvent.findMany({
        where: { connectionId: connection.id },
        select: { externalId: true },
      }),
    ]);
    // Our own booking events are already bookings: counting them twice would hide nothing new
    // but would block a booking that is being moved.
    const own = new Set(ours.map((event) => event.externalId));
    const busy = events.filter((event) => !own.has(event.id) && event.end > event.start);
    await this.db.$transaction([
      this.db.calendarBusy.deleteMany({ where: { connectionId: connection.id } }),
      this.db.calendarBusy.createMany({
        data: busy.map((event) => ({
          connectionId: connection.id,
          lawyerId: connection.lawyerId,
          startsAt: event.start,
          endsAt: event.end,
        })),
      }),
      this.db.calendarConnection.update({
        where: { id: connection.id },
        data: { syncedAt: new Date() },
      }),
    ]);
  }

  /** New confirmed appointments go into the calendar; cancelled ones come out. */
  private async writeEvents(
    connection: CalendarConnection,
    client: CalendarClient,
    token: string,
  ): Promise<void> {
    const missing = await this.db.booking.findMany({
      where: {
        lawyerId: connection.lawyerId,
        type: "scheduled",
        status: "confirmed",
        startsAt: { gt: new Date() },
        NOT: { id: { in: await this.writtenIds(connection.id) } },
      },
      orderBy: { startsAt: "asc" },
      take: 50,
      select: {
        id: true,
        reference: true,
        serviceName: true,
        clientName: true,
        mode: true,
        startsAt: true,
        endsAt: true,
      },
    });
    for (const booking of missing) {
      const externalId = await client.createEvent(token, {
        title: `Get A Lawyer: ${booking.serviceName}`,
        description: [
          `Client: ${booking.clientName}`,
          `How: ${SERVICE_MODE_LABELS[booking.mode]}`,
          `Reference: ${booking.reference}`,
          `${this.config.publicUrl}/portal/bookings/${booking.id}`,
        ].join("\n"),
        start: booking.startsAt,
        end: booking.endsAt,
      });
      await this.db.calendarEvent.create({
        data: { connectionId: connection.id, bookingId: booking.id, externalId },
      });
    }
    const stale = await this.db.calendarEvent.findMany({
      where: {
        connectionId: connection.id,
        bookingId: {
          in: (
            await this.db.booking.findMany({
              where: {
                lawyerId: connection.lawyerId,
                status: { in: ["cancelled", "declined", "expired"] },
                startsAt: { gt: new Date(Date.now() - DAY_MS) },
              },
              select: { id: true },
            })
          ).map((booking) => booking.id),
        },
      },
    });
    for (const event of stale) {
      await client.deleteEvent(token, event.externalId);
      await this.db.calendarEvent.delete({ where: { id: event.id } });
    }
  }

  private async writtenIds(connectionId: string): Promise<string[]> {
    const rows = await this.db.calendarEvent.findMany({
      where: { connectionId },
      select: { bookingId: true },
    });
    return rows.map((row) => row.bookingId);
  }

  // ── Token encryption (AES-256-GCM) ───────────────────────────────────────────────────────

  private seal(value: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
  }

  private open(sealed: string): string {
    const raw = Buffer.from(sealed, "base64");
    const decipher = createDecipheriv("aes-256-gcm", this.key, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  }
}
