import { describe, expect, it } from "vitest";
import { addDays, fromLondon, toLondon } from "./london-time.js";
import { freeSlots, type SlotInput, type SlotLawyer, type Span } from "./slots.js";

/** A UK date and time, e.g. at("2027-01-11", "09:30"). 11 Jan 2027 is a Monday. */
const at = (date: string, time: string): Date => {
  const [hour, minute] = time.split(":").map(Number);
  return fromLondon(date, hour! * 60 + minute!);
};
const span = (date: string, from: string, to: string): Span => ({
  start: at(date, from),
  end: at(date, to),
});
const MON = "2027-01-11";
const NINE_TO_FIVE = [0, 1, 2, 3, 4].map((weekday) => ({
  weekday,
  startMinute: 9 * 60,
  endMinute: 17 * 60,
}));

const lawyer = (id: string, over: Partial<SlotLawyer> = {}): SlotLawyer => ({
  id,
  hours: NINE_TO_FIVE,
  timeOff: [],
  calendarBusy: [],
  bookings: [],
  ...over,
});

/** One Monday, asked for on the Friday before, 60-minute service, no buffer. */
const input = (over: Partial<SlotInput> = {}): SlotInput => ({
  now: at("2027-01-08", "12:00"),
  from: at(MON, "00:00"),
  to: at(addDays(MON, 1), "00:00"),
  durationMinutes: 60,
  bufferMinutes: 0,
  minNoticeMinutes: 120,
  windowDays: 60,
  lawyers: [lawyer("a")],
  ...over,
});

const times = (over: Partial<SlotInput> = {}): string[] =>
  freeSlots(input(over)).map((slot) => {
    const local = toLondon(slot.start).minute;
    return `${String(Math.floor(local / 60)).padStart(2, "0")}:${String(local % 60).padStart(2, "0")}`;
  });

describe("freeSlots (PRD W5)", () => {
  it("offers every quarter hour that fits inside working hours", () => {
    const slots = times();
    expect(slots[0]).toBe("09:00");
    expect(slots.at(-1)).toBe("16:00"); // a 60-minute slot must end by 17:00
    expect(slots).toHaveLength(29);
  });

  it("offers nothing outside working hours or on a day off", () => {
    expect(times({ lawyers: [lawyer("a", { hours: [] })] })).toEqual([]);
    const sunday = addDays(MON, 6);
    expect(times({ from: at(sunday, "00:00"), to: at(addDays(sunday, 1), "00:00") })).toEqual([]);
  });

  it("handles a split day (lunch break)", () => {
    const hours = [
      { weekday: 0, startMinute: 9 * 60, endMinute: 12 * 60 },
      { weekday: 0, startMinute: 13 * 60, endMinute: 15 * 60 },
    ];
    const slots = times({ lawyers: [lawyer("a", { hours })] });
    expect(slots).toContain("11:00");
    expect(slots).not.toContain("11:15");
    expect(slots).not.toContain("12:30");
    expect(slots).toContain("13:00");
    expect(slots.at(-1)).toBe("14:00");
  });

  it.each([
    ["time off", { timeOff: [span(MON, "10:00", "12:00")] }],
    ["a linked calendar entry", { calendarBusy: [span(MON, "10:00", "12:00")] }],
    ["another booking", { bookings: [span(MON, "10:00", "12:00")] }],
  ])("blocks slots that touch %s", (_name, over) => {
    const slots = times({ lawyers: [lawyer("a", over)] });
    expect(slots).toContain("09:00"); // ends exactly as the block starts
    expect(slots).not.toContain("09:15");
    expect(slots).not.toContain("11:45");
    expect(slots).toContain("12:00");
  });

  it("keeps the buffer free around bookings only", () => {
    const booked = { bookings: [span(MON, "10:00", "11:00")] };
    const slots = times({ bufferMinutes: 30, lawyers: [lawyer("a", booked)] });
    expect(slots).not.toContain("09:00"); // ends 10:00: no 30 minutes before the booking
    expect(slots).not.toContain("09:15");
    expect(slots).not.toContain("11:15");
    expect(slots).toContain("11:30");
    // Time off needs no buffer.
    const off = { timeOff: [span(MON, "10:00", "11:00")] };
    expect(times({ bufferMinutes: 30, lawyers: [lawyer("a", off)] })).toContain("11:00");
  });

  it("starts no sooner than the minimum notice", () => {
    const slots = times({ now: at(MON, "09:10"), minNoticeMinutes: 120 });
    expect(slots[0]).toBe("11:15");
    expect(times({ now: at(MON, "09:15"), minNoticeMinutes: 120 })[0]).toBe("11:15");
    expect(times({ now: at(MON, "09:10"), minNoticeMinutes: 0 })[0]).toBe("09:15");
  });

  it("offers nothing beyond the booking window", () => {
    expect(times({ windowDays: 2 })).toEqual([]); // Monday is three days after Friday
    expect(times({ windowDays: 3 }).at(-1)).toBe("11:45"); // the window ends Monday 12:00
  });

  it("only returns slots that start inside the asked range", () => {
    const slots = times({ from: at(MON, "14:00"), to: at(MON, "15:00") });
    expect(slots).toEqual(["14:00", "14:15", "14:30", "14:45"]);
  });

  it("gives 'any lawyer' slots to the free lawyer with the fewest bookings that day", () => {
    const busy = lawyer("busy", { bookings: [span(MON, "09:00", "10:00")] });
    const quiet = lawyer("quiet");
    const slots = freeSlots(input({ lawyers: [busy, quiet] }));
    const nine = slots.find((slot) => slot.start.getTime() === at(MON, "09:00").getTime());
    expect(nine).toMatchObject({ lawyerId: "quiet", freeLawyerIds: ["quiet"] });
    const two = slots.find((slot) => slot.start.getTime() === at(MON, "14:00").getTime());
    expect(two).toMatchObject({ lawyerId: "quiet", freeLawyerIds: ["busy", "quiet"] });
  });

  it("breaks a tie by the order the lawyers are given in", () => {
    const [first] = freeSlots(input({ lawyers: [lawyer("first"), lawyer("second")] }));
    expect(first?.lawyerId).toBe("first");
  });

  it("counts bookings per day, not in total", () => {
    const yesterdayHeavy = lawyer("a", {
      bookings: [span("2027-01-08", "09:00", "10:00"), span("2027-01-08", "11:00", "12:00")],
    });
    const todayOne = lawyer("b", { bookings: [span(MON, "16:00", "17:00")] });
    const [first] = freeSlots(input({ lawyers: [todayOne, yesterdayHeavy] }));
    expect(first?.lawyerId).toBe("a");
  });

  it("returns nothing when no lawyer delivers the service", () => {
    expect(freeSlots(input({ lawyers: [] }))).toEqual([]);
  });

  it("keeps UK working hours across the clock change", () => {
    // Clocks go forward on Sunday 28 March 2027: Monday 29 March is UTC+1.
    const summer = "2027-03-29";
    const [first] = freeSlots(
      input({
        now: at("2027-03-26", "12:00"),
        from: at(summer, "00:00"),
        to: at(addDays(summer, 1), "00:00"),
      }),
    );
    expect(first?.start.toISOString()).toBe("2027-03-29T08:00:00.000Z");
    const [winter] = freeSlots(input());
    expect(winter?.start.toISOString()).toBe("2027-01-11T09:00:00.000Z");
  });
});
