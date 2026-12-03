import { toLondon } from "./london-time.js";

/** A stretch of time, from `start` up to but not including `end`. */
export interface Span {
  start: Date;
  end: Date;
}

export interface SlotLawyer {
  id: string;
  /** Working week in UK time. Weekday 0 = Monday; minutes since midnight. */
  hours: { weekday: number; startMinute: number; endMinute: number }[];
  timeOff: Span[];
  /** Busy times from the lawyer's linked calendar. */
  calendarBusy: Span[];
  /** Bookings that hold the lawyer's time. */
  bookings: Span[];
}

export interface SlotInput {
  /** The current moment. Passed in so the rule never reads a clock. */
  now: Date;
  /** Only slots that start inside this stretch are returned. */
  from: Date;
  to: Date;
  durationMinutes: number;
  /** Free time the firm wants between two appointments. */
  bufferMinutes: number;
  /** The earliest a client may book: this long from now. */
  minNoticeMinutes: number;
  /** The latest a client may book: this many days from now. */
  windowDays: number;
  /** Lawyers who deliver the service. One lawyer, or several for "any lawyer". */
  lawyers: SlotLawyer[];
}

export interface Slot {
  start: Date;
  end: Date;
  /** Who takes it: of the free lawyers, the one with the fewest bookings that day. */
  lawyerId: string;
  /** Everyone who is free at this time. */
  freeLawyerIds: string[];
}

/** Slots start on the quarter hour. */
export const SLOT_STEP_MINUTES = 15;
const MINUTE = 60_000;
const STEP = SLOT_STEP_MINUTES * MINUTE;

const overlaps = (aStart: number, aEnd: number, b: Span): boolean =>
  aStart < b.end.getTime() && aEnd > b.start.getTime();

/**
 * PRD W5. A slot is free when the lawyer is working, not on time off, not busy in their linked
 * calendar, has no other booking (plus buffer), and the start is at least the minimum notice
 * from now and within the booking window. With several lawyers ("any lawyer") the slot goes to
 * the free lawyer with the fewest bookings that day.
 */
export function freeSlots(input: SlotInput): Slot[] {
  const { now, durationMinutes, bufferMinutes, lawyers } = input;
  if (durationMinutes <= 0 || lawyers.length === 0) return [];

  const earliest = Math.max(input.from.getTime(), now.getTime() + input.minNoticeMinutes * MINUTE);
  const latest = Math.min(input.to.getTime(), now.getTime() + input.windowDays * 24 * 60 * MINUTE);
  const duration = durationMinutes * MINUTE;
  const buffer = bufferMinutes * MINUTE;

  const bookingsPerDay = lawyers.map((lawyer) => {
    const counts = new Map<string, number>();
    for (const booking of lawyer.bookings) {
      const day = toLondon(booking.start).date;
      counts.set(day, (counts.get(day) ?? 0) + 1);
    }
    return counts;
  });

  const slots: Slot[] = [];
  // Quarter hours line up in UTC and in UK time, so stepping in UTC is enough.
  for (let start = Math.ceil(earliest / STEP) * STEP; start < latest; start += STEP) {
    const end = start + duration;
    const local = toLondon(new Date(start));
    const localEnd = local.minute + durationMinutes;

    const free: number[] = [];
    lawyers.forEach((lawyer, index) => {
      const working = lawyer.hours.some(
        (hours) =>
          hours.weekday === local.weekday &&
          local.minute >= hours.startMinute &&
          localEnd <= hours.endMinute,
      );
      if (!working) return;
      if (lawyer.timeOff.some((span) => overlaps(start, end, span))) return;
      if (lawyer.calendarBusy.some((span) => overlaps(start, end, span))) return;
      if (lawyer.bookings.some((span) => overlaps(start - buffer, end + buffer, span))) return;
      free.push(index);
    });
    if (free.length === 0) continue;

    // Fewest bookings that day wins; a tie goes to the lawyer listed first.
    const count = (index: number) => bookingsPerDay[index]?.get(local.date) ?? 0;
    const chosen = free.reduce((best, index) => (count(index) < count(best) ? index : best));
    slots.push({
      start: new Date(start),
      end: new Date(end),
      lawyerId: lawyers[chosen]!.id,
      freeLawyerIds: free.map((index) => lawyers[index]!.id),
    });
  }
  return slots;
}
