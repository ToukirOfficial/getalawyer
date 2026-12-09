import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  type CallDto,
  type CallJoinDto,
  type PortalVideoCheckDto,
  VIDEO_CHECK_MINUTES,
  type VideoCheckDto,
  type WorkingHoursInput,
} from "@gal/shared";
import { clock } from "../availability/availability.service.js";
import { icsText, icsTime } from "../bookings/bookings.service.js";
import { AuditService } from "../common/audit.service.js";
import type { AuthUser, FirmUser } from "../common/decorators.js";
import type { Prisma } from "../generated/prisma/client.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { freeSlots } from "../rules/slots.js";
import { CALL_OPENS_MINUTES, callPhase } from "../rules/video-call.js";
import { when as formatLondon } from "../bookings/text.js";
import { DailyService } from "../video/daily.service.js";

/** Slots start at least this long from now, and up to two weeks ahead. */
const NOTICE_MINUTES = 120;
const WINDOW_DAYS = 14;

const checkInclude = {
  firm: { select: { id: true, name: true } },
  verifier: { select: { name: true, email: true } },
} satisfies Prisma.VideoCheckInclude;
type CheckRow = Prisma.VideoCheckGetPayload<{ include: typeof checkInclude }>;

export const toVideoCheckDto = (row: CheckRow): VideoCheckDto => ({
  id: row.id,
  firm: row.firm,
  verifierName: row.verifier.name,
  startsAt: row.startsAt.toISOString(),
  endsAt: row.endsAt.toISOString(),
  status: row.status,
  canReschedule: row.status === "booked" && !row.rescheduled && row.startsAt > new Date(),
});

/**
 * PRD 5.10 check 4 and P-40: an individual books a short video call with a verifier, from the
 * verifiers' weekly hours on the normal slot engine. No payment, one change of time, no recording.
 */
@Injectable()
export class VideoChecksService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(NotificationsService) private readonly notify: NotificationsService,
    @Inject(DailyService) private readonly daily: DailyService,
  ) {}

  // ── Verifier hours ────────────────────────────────────────────────────────────────────────

  async hours(
    user: AuthUser,
  ): Promise<{ hours: { weekday: number; start: string; end: string }[] }> {
    const rows = await this.db.verifierHours.findMany({
      where: { userId: user.id },
      orderBy: [{ weekday: "asc" }, { startMinute: "asc" }],
    });
    return {
      hours: rows.map((row) => ({
        weekday: row.weekday,
        start: clock(row.startMinute),
        end: clock(row.endMinute),
      })),
    };
  }

  async saveHours(user: AuthUser, input: WorkingHoursInput) {
    await this.db.$transaction(async (tx) => {
      await tx.verifierHours.deleteMany({ where: { userId: user.id } });
      await tx.verifierHours.createMany({
        data: input.hours.map((block) => ({
          userId: user.id,
          weekday: block.weekday,
          startMinute: block.start,
          endMinute: block.end,
        })),
      });
    });
    return this.hours(user);
  }

  // ── The individual's side ─────────────────────────────────────────────────────────────────

  /** Only the owner of an individual account books a video check. */
  private async individual(user: FirmUser) {
    const firm = await this.db.firm.findUniqueOrThrow({
      where: { id: user.firmId },
      select: { id: true, name: true, accountType: true, status: true },
    });
    if (firm.accountType !== "individual" || user.role !== "owner") {
      throw new ForbiddenException("Only individual lawyers book a video check.");
    }
    return firm;
  }

  private current(firmId: string) {
    return this.db.videoCheck.findFirst({
      where: { firmId, status: { in: ["booked", "done"] } },
      include: checkInclude,
      orderBy: { createdAt: "desc" },
    });
  }

  /** Free 15-minute times across every verifier not linked to this firm. */
  private async freeTimes(firmId: string, now: Date) {
    const to = new Date(now.getTime() + WINDOW_DAYS * 86_400_000);
    const verifiers = await this.db.user.findMany({
      where: {
        platformRole: "verifier",
        status: "active",
        OR: [{ linkedFirmId: null }, { linkedFirmId: { not: firmId } }],
      },
      select: {
        id: true,
        verifierHours: true,
        videoChecks: {
          where: { status: "booked", endsAt: { gt: now }, firmId: { not: firmId } },
          select: { startsAt: true, endsAt: true },
        },
      },
    });
    return freeSlots({
      now,
      from: now,
      to,
      durationMinutes: VIDEO_CHECK_MINUTES,
      bufferMinutes: 0,
      minNoticeMinutes: NOTICE_MINUTES,
      windowDays: WINDOW_DAYS,
      lawyers: verifiers.map((verifier) => ({
        id: verifier.id,
        hours: verifier.verifierHours,
        timeOff: [],
        calendarBusy: [],
        bookings: verifier.videoChecks.map((c) => ({ start: c.startsAt, end: c.endsAt })),
      })),
    });
  }

  async portal(user: FirmUser): Promise<PortalVideoCheckDto> {
    const firm = await this.individual(user);
    const current = await this.current(firm.id);
    const dto = current ? toVideoCheckDto(current) : null;
    let reason: string | null = null;
    if (firm.status === "approved") reason = "Your account is approved.";
    else if (dto?.status === "done") reason = "Your video check is done.";
    else if (dto && !dto.canReschedule) reason = "You have already changed the time once.";
    const slots = reason ? [] : await this.freeTimes(firm.id, new Date());
    if (!reason && slots.length === 0) {
      reason = "No verifier has a free time in the next two weeks. Try again tomorrow.";
    }
    return {
      current: dto,
      slots: slots.map((slot) => ({
        start: slot.start.toISOString(),
        end: slot.end.toISOString(),
      })),
      reason,
    };
  }

  /** Book, or move the booked check once. */
  async book(user: FirmUser, start: string): Promise<VideoCheckDto> {
    const firm = await this.individual(user);
    if (firm.status === "approved") throw new ConflictException("Your account is approved.");
    const current = await this.current(firm.id);
    if (current?.status === "done") throw new ConflictException("Your video check is done.");
    if (current && !toVideoCheckDto(current).canReschedule) {
      throw new ConflictException("You have already changed the time once.");
    }
    const now = new Date();
    const slot = (await this.freeTimes(firm.id, now)).find(
      (free) => free.start.getTime() === new Date(start).getTime(),
    );
    if (!slot) {
      throw new UnprocessableEntityException({
        message: "Some fields need fixing",
        fields: [{ field: "start", message: "That time has just gone. Pick another." }],
      });
    }
    const saved = await this.db.$transaction(async (tx) => {
      // Two people picking the same verifier's last free time: the second one is refused.
      const clash = await tx.videoCheck.findFirst({
        where: {
          verifierId: slot.lawyerId,
          status: "booked",
          startsAt: { lt: slot.end },
          endsAt: { gt: slot.start },
          ...(current ? { id: { not: current.id } } : {}),
        },
      });
      if (clash) throw new ConflictException("That time has just gone. Pick another.");
      const data = {
        verifierId: slot.lawyerId,
        startsAt: slot.start,
        endsAt: slot.end,
        roomName: null,
        roomUrl: null,
      };
      const row = current
        ? await tx.videoCheck.update({
            where: { id: current.id },
            data: { ...data, rescheduled: true },
            include: checkInclude,
          })
        : await tx.videoCheck.create({
            data: { ...data, firmId: firm.id },
            include: checkInclude,
          });
      await this.audit.log(
        {
          actor: user,
          action: current ? "video_check.moved" : "video_check.booked",
          entity: "VideoCheck",
          entityId: row.id,
          firmId: firm.id,
          before: current ? { startsAt: current.startsAt.toISOString() } : undefined,
          after: { startsAt: row.startsAt.toISOString(), verifierId: row.verifierId },
        },
        tx,
      );
      return row;
    });
    const me = await this.db.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { email: true },
    });
    await this.tellBoth(saved, current !== null, me.email);
    return toVideoCheckDto(saved);
  }

  /** Email and a calendar link to both sides (PRD 8). */
  private async tellBoth(check: CheckRow, moved: boolean, lawyerEmail: string): Promise<void> {
    const when = formatLondon(check.startsAt);
    const subject = moved ? `Video check moved to ${when}` : `Video check booked for ${when}`;
    await this.notify.email({
      to: lawyerEmail,
      firmId: check.firmId,
      subject,
      text: [
        `Your ${VIDEO_CHECK_MINUTES}-minute video check with ${check.verifier.name} is on ${when} (UK time).`,
        "Have your photo ID ready and your camera on. The call is not recorded.",
        moved ? "" : "You can change the time once from your portal.",
        "",
        `Join and see the details: ${this.notify.link("/portal/video-check")}`,
        `Add it to your calendar: ${this.notify.link("/api/portal/video-check/calendar.ics")}`,
      ].join("\n"),
    });
    await this.notify.email({
      to: check.verifier.email,
      subject: `${subject}: ${check.firm.name}`,
      text: [
        `Video check with ${check.firm.name} on ${when} (UK time).`,
        "",
        `Open the account: ${this.notify.link(`/admin/firms/${check.firmId}`)}`,
        `Add it to your calendar: ${this.notify.link(`/api/admin/video-checks/${check.id}/calendar.ics`)}`,
      ].join("\n"),
    });
  }

  private ics(check: CheckRow, other: string, link: string): string {
    return [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Get A Lawyer//Video checks//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      `UID:${check.id}@getalawyer`,
      `DTSTAMP:${icsTime(check.updatedAt)}`,
      `DTSTART:${icsTime(check.startsAt)}`,
      `DTEND:${icsTime(check.endsAt)}`,
      `SUMMARY:${icsText(`Get A Lawyer video check with ${other}`)}`,
      "LOCATION:Video call",
      `DESCRIPTION:${icsText(`Join here: ${link}`)}`,
      `STATUS:${check.status === "cancelled" ? "CANCELLED" : "CONFIRMED"}`,
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ].join("\r\n");
  }

  async portalCalendar(user: FirmUser): Promise<string> {
    const firm = await this.individual(user);
    const check = await this.current(firm.id);
    if (!check) throw new NotFoundException("No video check is booked.");
    return this.ics(check, check.verifier.name, this.notify.link("/portal/video-check/call"));
  }

  // ── The verifier's side ───────────────────────────────────────────────────────────────────

  /** Upcoming checks: a verifier sees their own, an admin sees all. Never the linked firm's. */
  async upcoming(user: AuthUser): Promise<VideoCheckDto[]> {
    const rows = await this.db.videoCheck.findMany({
      where: {
        status: "booked",
        endsAt: { gt: new Date() },
        ...(user.role === "platform_verifier" ? { verifierId: user.id } : {}),
        ...(user.linkedFirmId ? { firmId: { not: user.linkedFirmId } } : {}),
      },
      include: checkInclude,
      orderBy: { startsAt: "asc" },
      take: 50,
    });
    return rows.map(toVideoCheckDto);
  }

  /** The verifier who holds it; an admin may stand in. Never on their linked firm. */
  private async forStaff(user: AuthUser, id: string): Promise<CheckRow> {
    const check = await this.db.videoCheck.findUnique({ where: { id }, include: checkInclude });
    if (!check || (user.role === "platform_verifier" && check.verifierId !== user.id)) {
      throw new NotFoundException("Video check not found");
    }
    if (user.linkedFirmId === check.firmId) {
      throw new ForbiddenException("This is your linked firm. Another verifier must do it.");
    }
    return check;
  }

  async staffCalendar(user: AuthUser, id: string): Promise<string> {
    const check = await this.forStaff(user, id);
    return this.ics(check, check.firm.name, this.notify.link(`/admin/video-checks/${id}/call`));
  }

  // ── The call ──────────────────────────────────────────────────────────────────────────────

  private async forIndividual(user: FirmUser): Promise<CheckRow> {
    const firm = await this.individual(user);
    const check = await this.current(firm.id);
    if (!check) throw new NotFoundException("No video check is booked.");
    return check;
  }

  /** Shaped like a booking's call so the same call room can show it. */
  private state(check: CheckRow, role: "client" | "lawyer", otherName: string): CallDto {
    const now = new Date();
    return {
      role,
      status:
        check.status === "done"
          ? "completed"
          : check.status === "cancelled"
            ? "cancelled"
            : "confirmed",
      phase: check.status === "booked" ? callPhase({ ...check, now }) : "over",
      serviceName: "Video check",
      otherName,
      opensAt: new Date(check.startsAt.getTime() - CALL_OPENS_MINUTES * 60_000).toISOString(),
      startsAt: check.startsAt.toISOString(),
      endsAt: check.endsAt.toISOString(),
      now: now.toISOString(),
      youJoined: false,
      otherJoined: false,
      noShowAt: check.endsAt.toISOString(),
      standIn: !this.daily.enabled,
      type: "scheduled",
      acceptBy: null,
      joinBy: null,
      minutes: null,
    };
  }

  async individualCall(user: FirmUser): Promise<CallDto> {
    const check = await this.forIndividual(user);
    return this.state(check, "client", check.verifier.name);
  }

  async staffCall(user: AuthUser, id: string): Promise<CallDto> {
    const check = await this.forStaff(user, id);
    return this.state(check, "lawyer", check.firm.name);
  }

  private async join(
    check: CheckRow,
    who: "client" | "lawyer",
    name: string,
  ): Promise<CallJoinDto> {
    if (check.status !== "booked") throw new ConflictException("This video check is over.");
    const phase = callPhase({ ...check, now: new Date() });
    if (phase === "early") {
      throw new ConflictException(
        `The room opens ${CALL_OPENS_MINUTES} minutes before the start time.`,
      );
    }
    if (phase === "over") throw new ConflictException("This video check has ended.");
    if (!this.daily.enabled) return { url: null, token: null };
    const opensAt = new Date(check.startsAt.getTime() - CALL_OPENS_MINUTES * 60_000);
    const room = check.roomName ?? `galcheck-${check.id}`;
    const url = check.roomUrl ?? (await this.daily.ensureRoom(room, opensAt, check.endsAt));
    if (!check.roomUrl) {
      await this.db.videoCheck.update({
        where: { id: check.id },
        data: { roomName: room, roomUrl: url },
      });
    }
    const token = await this.daily.joinToken({ room, who, name, opensAt, endsAt: check.endsAt });
    return { url, token };
  }

  async individualJoin(user: FirmUser): Promise<CallJoinDto> {
    const check = await this.forIndividual(user);
    const me = await this.db.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { name: true },
    });
    return this.join(check, "client", me.name);
  }

  async staffJoin(user: AuthUser, id: string): Promise<CallJoinDto> {
    const check = await this.forStaff(user, id);
    const me = await this.db.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { name: true },
    });
    return this.join(check, "lawyer", me.name);
  }
}
