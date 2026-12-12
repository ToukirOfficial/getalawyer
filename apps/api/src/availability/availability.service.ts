import { ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  type AvailabilityDto,
  type FirmLawyerDto,
  type TimeOffInput,
  type WorkingHoursInput,
} from "@gal/shared";
import { CalendarService } from "../calendar/calendar.service.js";
import type { FirmUser } from "../common/decorators.js";
import { LIVE_STATUSES } from "../rules/booking-status.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { addDays, fromLondon, toLondon } from "../rules/london-time.js";
import { freeSlots, type Slot, type SlotLawyer } from "../rules/slots.js";

export const clock = (minute: number): string =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

export interface SlotQuestion {
  firm: { bufferMinutes: number; windowDays: number; minNoticeMinutes: number };
  durationMinutes: number;
  /** Lawyers to consider, in the order ties are broken. */
  lawyerIds: string[];
  from: Date;
  to: Date;
  now: Date;
  /** A booking being moved does not block its own new time. */
  ignoreBookingId?: string;
}

/** Weekly hours and time off per lawyer (P-12), and the free slots that follow from them. */
@Injectable()
export class AvailabilityService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(CalendarService) private readonly calendars: CalendarService,
  ) {}

  /** Managers see every lawyer in the firm; a lawyer sees only themselves. */
  async lawyers(user: FirmUser): Promise<FirmLawyerDto[]> {
    const lawyers = await this.db.lawyerProfile.findMany({
      where: {
        firmId: user.firmId,
        member: { removedAt: null },
        ...(user.role === "lawyer" ? { id: user.lawyerId ?? "none-yet" } : {}),
      },
      select: { id: true, status: true, member: { select: { user: { select: { name: true } } } } },
      orderBy: { createdAt: "asc" },
    });
    return lawyers.map((lawyer) => ({
      id: lawyer.id,
      name: lawyer.member.user.name,
      status: lawyer.status,
    }));
  }

  /** Owner and firm admin: any lawyer in their firm. Lawyer: their own profile only. */
  private async lawyer(user: FirmUser, lawyerId: string): Promise<FirmLawyerDto> {
    if (user.role === "lawyer" && user.lawyerId !== lawyerId) {
      throw new ForbiddenException("You can only change your own availability");
    }
    const lawyer = await this.db.lawyerProfile.findFirst({
      where: { id: lawyerId, firmId: user.firmId, member: { removedAt: null } },
      select: { id: true, status: true, member: { select: { user: { select: { name: true } } } } },
    });
    if (!lawyer) throw new NotFoundException("Lawyer not found");
    return { id: lawyer.id, name: lawyer.member.user.name, status: lawyer.status };
  }

  async availability(user: FirmUser, lawyerId: string): Promise<AvailabilityDto> {
    const lawyer = await this.lawyer(user, lawyerId);
    const [hours, timeOff] = await Promise.all([
      this.db.workingHours.findMany({
        where: { lawyerId },
        orderBy: [{ weekday: "asc" }, { startMinute: "asc" }],
      }),
      // Time off that has already ended is of no use on the screen.
      this.db.timeOff.findMany({
        where: { lawyerId, endsAt: { gt: new Date() } },
        orderBy: { startsAt: "asc" },
      }),
    ]);
    return {
      lawyer,
      hours: hours.map((block) => ({
        weekday: block.weekday,
        start: clock(block.startMinute),
        end: clock(block.endMinute),
      })),
      timeOff: timeOff.map((off) => ({
        id: off.id,
        from: toLondon(off.startsAt).date,
        to: toLondon(new Date(off.endsAt.getTime() - 1)).date,
        note: off.note,
      })),
    };
  }

  async saveHours(
    user: FirmUser,
    lawyerId: string,
    input: WorkingHoursInput,
  ): Promise<AvailabilityDto> {
    await this.lawyer(user, lawyerId);
    await this.db.$transaction([
      this.db.workingHours.deleteMany({ where: { lawyerId } }),
      this.db.workingHours.createMany({
        data: input.hours.map((block) => ({
          firmId: user.firmId,
          lawyerId,
          weekday: block.weekday,
          startMinute: block.start,
          endMinute: block.end,
        })),
      }),
    ]);
    return this.availability(user, lawyerId);
  }

  /** Whole UK days, first and last included. */
  async addTimeOff(
    user: FirmUser,
    lawyerId: string,
    input: TimeOffInput,
  ): Promise<AvailabilityDto> {
    await this.lawyer(user, lawyerId);
    await this.db.timeOff.create({
      data: {
        firmId: user.firmId,
        lawyerId,
        startsAt: fromLondon(input.from),
        endsAt: fromLondon(addDays(input.to, 1)),
        note: input.note,
      },
    });
    return this.availability(user, lawyerId);
  }

  async removeTimeOff(
    user: FirmUser,
    lawyerId: string,
    timeOffId: string,
  ): Promise<AvailabilityDto> {
    await this.lawyer(user, lawyerId);
    await this.db.timeOff.deleteMany({ where: { id: timeOffId, lawyerId, firmId: user.firmId } });
    return this.availability(user, lawyerId);
  }

  /**
   * Loads what the slot rule needs and asks it (PRD W5). A slot another client is paying for
   * is held like a booking, and so is a busy time in the lawyer's linked calendar.
   */
  async slots(question: SlotQuestion): Promise<Slot[]> {
    const { lawyerIds, from, to } = question;
    if (lawyerIds.length === 0 || from >= to) return [];
    // A day either side, so a booking just outside the window still counts with its buffer.
    const day = 86_400_000;
    const near = {
      lawyerId: { in: lawyerIds },
      startsAt: { lt: new Date(to.getTime() + day) },
      endsAt: { gt: new Date(from.getTime() - day) },
    };
    const span = { startsAt: true, endsAt: true, lawyerId: true } as const;
    const [hours, timeOff, bookings, holds, busy] = await Promise.all([
      this.db.workingHours.findMany({ where: { lawyerId: { in: lawyerIds } } }),
      this.db.timeOff.findMany({
        where: { lawyerId: { in: lawyerIds }, startsAt: { lt: to }, endsAt: { gt: from } },
      }),
      this.db.booking.findMany({
        where: {
          ...near,
          status: { in: [...LIVE_STATUSES] },
          ...(question.ignoreBookingId ? { id: { not: question.ignoreBookingId } } : {}),
        },
        select: span,
      }),
      this.db.checkout.findMany({
        where: { ...near, status: "open", expiresAt: { gt: question.now } },
        select: span,
      }),
      this.calendars.busyFor(lawyerIds, from, to),
    ]);
    const taken = [...bookings, ...holds];
    const lawyers: SlotLawyer[] = lawyerIds.map((id) => ({
      id,
      hours: hours.filter((block) => block.lawyerId === id),
      timeOff: timeOff
        .filter((off) => off.lawyerId === id)
        .map((off) => ({ start: off.startsAt, end: off.endsAt })),
      calendarBusy: busy.get(id) ?? [],
      bookings: taken
        .filter((booking) => booking.lawyerId === id)
        .map((booking) => ({ start: booking.startsAt, end: booking.endsAt })),
    }));
    return freeSlots({
      now: question.now,
      from,
      to,
      durationMinutes: question.durationMinutes,
      bufferMinutes: question.firm.bufferMinutes,
      minNoticeMinutes: question.firm.minNoticeMinutes,
      windowDays: question.firm.windowDays,
      lawyers,
    });
  }

  /** The next few distinct start times, soonest first: the next two days, then up to two weeks. */
  async nextSlots(question: Omit<SlotQuestion, "from" | "to">, count: number): Promise<Slot[]> {
    const day = 86_400_000;
    const start = question.now;
    const soon = new Date(start.getTime() + 2 * day);
    const picked: Slot[] = [];
    const seen = new Set<number>();
    const take = (slots: Slot[]) => {
      for (const slot of slots) {
        if (picked.length >= count) return;
        if (seen.has(slot.start.getTime())) continue;
        seen.add(slot.start.getTime());
        picked.push(slot);
      }
    };
    take(await this.slots({ ...question, from: start, to: soon }));
    if (picked.length < count) {
      take(await this.slots({ ...question, from: soon, to: new Date(start.getTime() + 14 * day) }));
    }
    return picked;
  }
}
