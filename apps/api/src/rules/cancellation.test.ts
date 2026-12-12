import { describe, expect, it } from "vitest";
import {
  addWorkingDays,
  type CancelInput,
  decideCancel,
  feeShareOfRefund,
  feeStatusFor,
  freeUntil,
} from "./cancellation.js";

const start = new Date("2026-12-10T10:00:00Z");
const hoursBefore = (hours: number) => new Date(start.getTime() - hours * 3_600_000);
const input = (over: Partial<CancelInput> = {}): CancelInput => ({
  by: "client",
  now: hoursBefore(48),
  startsAt: start,
  cutoffHours: 24,
  paidPence: 6000,
  feeHeldPence: 2500,
  ...over,
});

describe("decideCancel (PRD 5.6)", () => {
  const CASES: [string, Partial<CancelInput>, [number, number, boolean]][] = [
    // name, input, [refund, fee given back, in time]
    ["client, two days before: full refund", {}, [6000, 2500, true]],
    ["client, exactly at the cut-off: full refund", { now: hoursBefore(24) }, [6000, 2500, true]],
    [
      "client, one minute after the cut-off: no refund",
      { now: new Date(hoursBefore(24).getTime() + 60_000) },
      [0, 2500, false],
    ],
    [
      "client, an hour before: no refund, the firm gets our fee back",
      { now: hoursBefore(1) },
      [0, 2500, false],
    ],
    [
      "client, firm with a 2-hour cut-off, three hours before: full refund",
      { cutoffHours: 2, now: hoursBefore(3) },
      [6000, 2500, true],
    ],
    [
      "client, firm with a 48-hour cut-off, 30 hours before: no refund",
      { cutoffHours: 48, now: hoursBefore(30) },
      [0, 2500, false],
    ],
    [
      "client, deposit paid, late: deposit kept",
      { paidPence: 5000, feeHeldPence: 3600, now: hoursBefore(2) },
      [0, 3600, false],
    ],
    [
      "client, free booking, late: nothing to refund",
      { paidPence: 0, feeHeldPence: 0, now: hoursBefore(2) },
      [0, 0, false],
    ],
    [
      "firm, ten minutes before: full refund",
      { by: "firm", now: hoursBefore(1 / 6) },
      [6000, 2500, true],
    ],
    [
      "firm, after the start time: full refund",
      { by: "firm", now: hoursBefore(-1) },
      [6000, 2500, true],
    ],
    ["admin, late: full refund", { by: "admin", now: hoursBefore(1) }, [6000, 2500, true]],
    [
      "firm, part already refunded: the rest",
      { by: "firm", paidPence: 2000, feeHeldPence: 800 },
      [2000, 800, true],
    ],
  ];
  it.each(CASES)("%s", (_name, over, [refundPence, feeBackPence, inTime]) => {
    expect(decideCancel(input(over))).toEqual({ refundPence, feeBackPence, inTime });
  });

  it("the free time ends the firm's cut-off before the start", () => {
    expect(freeUntil(start, 24).toISOString()).toBe("2026-12-09T10:00:00.000Z");
    expect(freeUntil(start, 2).toISOString()).toBe("2026-12-10T08:00:00.000Z");
  });
});

describe("feeShareOfRefund (a refund reverses our fee in proportion)", () => {
  const payment = {
    amountPence: 6000,
    paidPence: 6000,
    applicationFeePence: 2500,
    feeHeldPence: 2500,
  };
  const CASES: [string, object, number][] = [
    ["full refund: the whole fee", { refundPence: 6000 }, 2500],
    ["half: half the fee", { refundPence: 3000 }, 1250],
    ["a third: rounded down to the penny", { refundPence: 2000 }, 833],
    ["one penny: nothing", { refundPence: 1 }, 0],
    [
      "the rest after a half refund: all the fee that is left",
      { paidPence: 3000, feeHeldPence: 1250, refundPence: 3000 },
      1250,
    ],
    [
      "never more than is still held",
      { paidPence: 5000, feeHeldPence: 100, refundPence: 3000 },
      100,
    ],
    [
      "no fee on the payment: nothing",
      { applicationFeePence: 0, feeHeldPence: 0, refundPence: 3000 },
      0,
    ],
  ];
  it.each(CASES)("%s", (_name, over, expected) => {
    expect(feeShareOfRefund({ ...payment, refundPence: 0, ...over })).toBe(expected);
  });
});

describe("feeStatusFor (PRD 5.8.5)", () => {
  const CASES: [string, Parameters<typeof feeStatusFor>[0], string][] = [
    [
      "waiting to happen",
      { status: "confirmed", feeType: "new_client", paidPence: 6000 },
      "pending",
    ],
    ["completed, paid", { status: "completed", feeType: "new_client", paidPence: 6000 }, "earned"],
    ["completed, free", { status: "completed", feeType: "new_client", paidPence: 0 }, "earned"],
    [
      "client did not come, paid",
      { status: "no_show_client", feeType: "new_client", paidPence: 6000 },
      "earned",
    ],
    [
      "client did not come, free",
      { status: "no_show_client", feeType: "new_client", paidPence: 0 },
      "void",
    ],
    ["firm did not come", { status: "no_show_firm", feeType: "new_client", paidPence: 0 }, "void"],
    ["cancelled in time", { status: "cancelled", feeType: "new_client", paidPence: 0 }, "void"],
    [
      "cancelled late, money kept",
      { status: "cancelled", feeType: "new_client", paidPence: 6000 },
      "void",
    ],
    ["refunded in full", { status: "refunded", feeType: "new_client", paidPence: 0 }, "void"],
    ["refunded in part", { status: "refunded", feeType: "new_client", paidPence: 3000 }, "earned"],
    [
      "processing fee, completed",
      { status: "completed", feeType: "processing", paidPence: 6000 },
      "earned",
    ],
    ["no fee at all", { status: "completed", feeType: "none", paidPence: 6000 }, "void"],
  ];
  it.each(CASES)("%s", (_name, given, expected) => {
    expect(feeStatusFor(given)).toBe(expected);
  });
});

describe("addWorkingDays", () => {
  it("skips the weekend", () => {
    // Thursday 3 December 2026 + 5 working days = Thursday 10 December.
    expect(addWorkingDays(new Date("2026-12-03T09:00:00Z"), 5).toISOString()).toBe(
      "2026-12-10T09:00:00.000Z",
    );
    // Friday + 1 = Monday.
    expect(addWorkingDays(new Date("2026-12-04T09:00:00Z"), 1).toISOString()).toBe(
      "2026-12-07T09:00:00.000Z",
    );
  });
});
