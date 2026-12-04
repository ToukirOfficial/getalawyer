import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
} from "@nestjs/common";
import type { CallDto, CallJoinDto } from "@gal/shared";
import { BookingsService } from "../bookings/bookings.service.js";
import { ChangesService } from "../bookings/changes.service.js";
import type { FirmUser } from "../common/decorators.js";
import type { Booking } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { QueueService } from "../queue/queue.service.js";
import { CALL_OPENS_MINUTES, callPhase, decideNoShow } from "../rules/video-call.js";
import { SettingsService } from "../settings/settings.service.js";
import { TalkNowService } from "../talk-now/talk-now.service.js";
import { DailyService } from "./daily.service.js";

type Who = "client" | "lawyer";
const NAMES = { client: "The client", lawyer: "The lawyer" } as const;
const opensAt = (booking: { startsAt: Date }) =>
  new Date(booking.startsAt.getTime() - CALL_OPENS_MINUTES * 60_000);

/**
 * Video appointments (PRD 5.5.5, 5.7): one private room per booking, open from 10 minutes
 * before the start until the booked end. Who joined comes from the video service, never from
 * what a browser claims; only the local stand-in (no video service) takes the page's word.
 */
@Injectable()
export class VideoService implements OnModuleInit {
  private readonly logger = new Logger("Video");

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(BookingsService) private readonly bookings: BookingsService,
    @Inject(ChangesService) private readonly changes: ChangesService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(DailyService) private readonly daily: DailyService,
    @Inject(QueueService) private readonly queue: QueueService,
    @Inject(TalkNowService) private readonly talkNow: TalkNowService,
  ) {}

  onModuleInit(): void {
    this.queue.register("video.tick", async () => {
      await this.tick();
    });
    this.queue.every("video.tick", 1);
  }

  // ── Finding the booking ───────────────────────────────────────────────────────────────────

  private async forClient(token: string): Promise<Booking> {
    const { id } = await this.bookings.byToken(token);
    return this.db.booking.findUniqueOrThrow({ where: { id } });
  }

  /** Only the lawyer the appointment is with can enter the room, not the rest of the firm. */
  private async forLawyer(user: FirmUser, id: string): Promise<Booking> {
    const booking = user.lawyerId
      ? await this.db.booking.findFirst({
          where: { id, firmId: user.firmId, lawyerId: user.lawyerId },
        })
      : null;
    if (!booking) throw new NotFoundException("Booking not found");
    return booking;
  }

  // ── What the page shows ───────────────────────────────────────────────────────────────────

  private async state(found: Booking, role: Who): Promise<CallDto> {
    // A request nobody answered ends the moment someone looks, not only when the timer runs.
    if (found.status === "requested") await this.talkNow.expire(found.id);
    const booking = await this.sync(
      found.status === "requested"
        ? await this.db.booking.findUniqueOrThrow({ where: { id: found.id } })
        : found,
    );
    const now = new Date();
    const live = booking.status === "confirmed" || booking.status === "in_progress";
    const lawyer = await this.db.lawyerProfile.findUniqueOrThrow({
      where: { id: booking.lawyerId },
      select: { member: { select: { user: { select: { name: true } } } } },
    });
    const { noShowMinutes } = await this.settings.get();
    return {
      role,
      status: booking.status,
      phase: booking.mode === "video" && live ? callPhase({ ...booking, now }) : "over",
      serviceName: booking.serviceName,
      otherName: role === "client" ? lawyer.member.user.name : booking.clientName,
      opensAt: opensAt(booking).toISOString(),
      startsAt: booking.startsAt.toISOString(),
      endsAt: booking.endsAt.toISOString(),
      now: now.toISOString(),
      youJoined: Boolean(role === "client" ? booking.clientJoinedAt : booking.lawyerJoinedAt),
      otherJoined: Boolean(role === "client" ? booking.lawyerJoinedAt : booking.clientJoinedAt),
      noShowAt: (
        booking.joinBy ?? new Date(booking.startsAt.getTime() + noShowMinutes * 60_000)
      ).toISOString(),
      standIn: !this.daily.enabled,
      type: booking.type,
      acceptBy: booking.acceptBy?.toISOString() ?? null,
      joinBy: booking.joinBy?.toISOString() ?? null,
      minutes: booking.blockMinutes,
    };
  }

  async clientState(token: string): Promise<CallDto> {
    return this.state(await this.forClient(token), "client");
  }

  async lawyerState(user: FirmUser, id: string): Promise<CallDto> {
    return this.state(await this.forLawyer(user, id), "lawyer");
  }

  // ── Joining ───────────────────────────────────────────────────────────────────────────────

  private async join(booking: Booking, who: Who, name: string): Promise<CallJoinDto> {
    const live = booking.status === "confirmed" || booking.status === "in_progress";
    if (booking.mode !== "video" || !live) {
      throw new ConflictException("There is no video call to join for this booking.");
    }
    const phase = callPhase({ ...booking, now: new Date() });
    if (phase === "early") {
      throw new ConflictException(
        `The room opens ${CALL_OPENS_MINUTES} minutes before the start time.`,
      );
    }
    if (phase === "over") throw new ConflictException("This call has ended.");

    if (!this.daily.enabled) {
      await this.joined(booking.id, who, new Date(), true);
      return { url: null, token: null };
    }
    const room = booking.roomName ?? `gal-${booking.id}`;
    const url =
      booking.roomUrl ?? (await this.daily.ensureRoom(room, opensAt(booking), booking.endsAt));
    if (!booking.roomUrl) {
      await this.db.booking.update({
        where: { id: booking.id },
        data: { roomName: room, roomUrl: url },
      });
    }
    const token = await this.daily.joinToken({
      room,
      who,
      name,
      opensAt: opensAt(booking),
      endsAt: booking.endsAt,
    });
    return { url, token };
  }

  async clientJoin(token: string): Promise<CallJoinDto> {
    const booking = await this.forClient(token);
    return this.join(booking, "client", booking.clientName);
  }

  async lawyerJoin(user: FirmUser, id: string): Promise<CallJoinDto> {
    const booking = await this.forLawyer(user, id);
    const person = await this.db.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { name: true },
    });
    return this.join(booking, "lawyer", person.name);
  }

  /** Stand-in only: with a video service, leaving is reported by the service itself. */
  private async leave(booking: Booking, who: Who): Promise<void> {
    if (this.daily.enabled) return;
    const there = who === "client" ? booking.clientJoinedAt : booking.lawyerJoinedAt;
    if (there) await this.note(booking, "left", `${NAMES[who]} left the video call`);
  }

  async clientLeave(token: string): Promise<void> {
    await this.leave(await this.forClient(token), "client");
  }

  async lawyerLeave(user: FirmUser, id: string): Promise<void> {
    await this.leave(await this.forLawyer(user, id), "lawyer");
  }

  // ── Who is there ──────────────────────────────────────────────────────────────────────────

  private note(booking: { id: string; firmId: string }, type: string, note: string) {
    return this.db.bookingEvent.create({
      data: { bookingId: booking.id, firmId: booking.firmId, type, note },
    });
  }

  /**
   * Someone is in the room. The first time is kept on the booking; when both have been there
   * the appointment is in progress. `everyTime` also writes repeat joins to the timeline.
   */
  private async joined(bookingId: string, who: Who, at: Date, everyTime: boolean): Promise<void> {
    const field = who === "client" ? "clientJoinedAt" : "lawyerJoinedAt";
    const first = await this.db.booking.updateMany({
      where: { id: bookingId, [field]: null },
      data: { [field]: at },
    });
    const booking = await this.db.booking.findUniqueOrThrow({ where: { id: bookingId } });
    if (first.count > 0 || everyTime) {
      await this.note(
        booking,
        "joined",
        `${NAMES[who]} ${first.count > 0 ? "joined" : "came back to"} the video call`,
      );
    }
    if (booking.clientJoinedAt && booking.lawyerJoinedAt) {
      const started = await this.db.booking.updateMany({
        where: { id: bookingId, status: "confirmed" },
        data: { status: "in_progress" },
      });
      if (started.count > 0) {
        await this.note(booking, "call_started", "Both joined: the call started");
        // Talk now: the clock and the charge start here.
        if (booking.type === "instant") await this.talkNow.started(booking.id);
      }
    }
  }

  /**
   * Without webhooks (local), ask the video service who is in the room. `force` asks even
   * with webhooks, so a lost webhook never turns into a wrong no-show.
   */
  private async sync(booking: Booking, force = false): Promise<Booking> {
    if (!this.daily.enabled || !booking.roomName) return booking;
    if (this.daily.webhooks && !force) return booking;
    if (booking.status !== "confirmed" || (booking.clientJoinedAt && booking.lawyerJoinedAt)) {
      return booking;
    }
    try {
      const present = await this.daily.present(booking.roomName);
      for (const who of ["client", "lawyer"] as const) {
        if (present.has(who)) await this.joined(booking.id, who, new Date(), false);
      }
    } catch (error) {
      this.logger.warn(`Could not ask who is in ${booking.roomName}: ${(error as Error).message}`);
    }
    return this.db.booking.findUniqueOrThrow({ where: { id: booking.id } });
  }

  /** Daily tells us who joined and left. Signature first; a repeated event is dropped. */
  async webhook(
    rawBody: Buffer | undefined,
    signature: string | undefined,
    timestamp: string | undefined,
  ): Promise<void> {
    const event = this.daily.webhookEvent(rawBody, signature, timestamp);
    if (!event) return;
    const joinedEvent = event.type === "participant.joined";
    if (!joinedEvent && event.type !== "participant.left") return;
    const { room, user_id: who } = event.payload;
    if (!room || (who !== "client" && who !== "lawyer")) return;
    const key = { provider_eventId: { provider: "daily", eventId: event.id } };
    if (await this.db.webhookEvent.findUnique({ where: key })) return;
    const booking = await this.db.booking.findUnique({ where: { roomName: room } });
    if (booking) {
      if (joinedEvent) {
        const at = event.payload.joined_at ? new Date(event.payload.joined_at * 1000) : new Date();
        await this.joined(booking.id, who, at, true);
      } else {
        await this.note(booking, "left", `${NAMES[who]} left the video call`);
      }
    }
    // Recorded last: if the work above fails, Daily's retry is handled, not dropped.
    await this.db.webhookEvent
      .create({ data: { provider: "daily", eventId: event.id, type: event.type } })
      .catch(() => undefined);
  }

  // ── The clock ─────────────────────────────────────────────────────────────────────────────

  /**
   * Every minute: decide no-shows once the waiting time has passed, complete calls that have
   * reached their end time, and delete rooms that are no longer needed.
   */
  async tick(now = new Date()): Promise<void> {
    const { noShowMinutes } = await this.settings.get();
    const waiting = await this.db.booking.findMany({
      where: {
        mode: "video",
        type: "scheduled",
        status: "confirmed",
        startsAt: { lte: new Date(now.getTime() - noShowMinutes * 60_000) },
      },
      take: 200,
    });
    for (const found of waiting) {
      const booking = await this.sync(found, true);
      if (booking.status !== "confirmed") continue;
      const decision = decideNoShow({
        startsAt: booking.startsAt,
        now,
        waitMinutes: noShowMinutes,
        clientJoined: Boolean(booking.clientJoinedAt),
        lawyerJoined: Boolean(booking.lawyerJoinedAt),
      });
      await this.settle(booking.id, () =>
        decision === "firm_no_show"
          ? this.changes.firmNoShow(booking.id)
          : decision === "client_no_show"
            ? this.changes.clientNoShow(booking.id)
            : Promise.resolve(),
      );
    }

    // Talk now (PRD 5.4.4): 3 minutes to join after the lawyer accepts, no charge either way.
    const late = await this.db.booking.findMany({
      where: { type: "instant", status: "confirmed", joinBy: { lte: now } },
      take: 200,
    });
    for (const found of late) {
      const booking = await this.sync(found, true);
      if (booking.status !== "confirmed" || !booking.joinBy) continue;
      const decision = decideNoShow({
        startsAt: booking.joinBy,
        now,
        waitMinutes: 0,
        clientJoined: Boolean(booking.clientJoinedAt),
        lawyerJoined: Boolean(booking.lawyerJoinedAt),
      });
      await this.settle(booking.id, () =>
        decision === "firm_no_show"
          ? this.talkNow.noShow(booking, "firm")
          : decision === "client_no_show"
            ? this.talkNow.noShow(booking, "client")
            : Promise.resolve(),
      );
    }

    const ended = await this.db.booking.findMany({
      where: { mode: "video", status: "in_progress", endsAt: { lte: now } },
      select: { id: true, type: true, lawyerId: true },
      take: 200,
    });
    for (const booking of ended) {
      await this.settle(booking.id, async () => {
        await this.changes.callEnded(booking.id);
        if (booking.type === "instant") await this.talkNow.ended(booking);
      });
    }

    if (!this.daily.enabled) return;
    const stale = await this.db.booking.findMany({
      where: {
        roomName: { not: null },
        OR: [{ status: { notIn: ["confirmed", "in_progress"] } }, { endsAt: { lte: now } }],
      },
      select: { id: true, roomName: true },
      take: 200,
    });
    for (const booking of stale) {
      await this.daily.deleteRoom(booking.roomName as string);
      await this.db.booking.update({
        where: { id: booking.id },
        data: { roomName: null, roomUrl: null },
      });
    }
  }

  /** One booking going wrong must not stop the rest. */
  private async settle(bookingId: string, action: () => Promise<void>): Promise<void> {
    try {
      await action();
    } catch (error) {
      if (error instanceof ConflictException) return;
      this.logger.error(`Booking ${bookingId}: ${(error as Error).message}`);
    }
  }
}
