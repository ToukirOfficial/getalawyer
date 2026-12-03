import { describe, expect, it } from "vitest";
import { BOOKING_STATUSES, type BookingStatus } from "@gal/shared";
import { type BookingMove, IllegalMoveError, nextStatus } from "./booking-status.js";

const MOVES: BookingMove[] = [
  "accept",
  "decline",
  "expire",
  "start",
  "complete",
  "cancel",
  "client_no_show",
  "firm_no_show",
  "refund",
];

/** Every arrow in the PRD's status diagram, and nothing else. */
const ALLOWED: [BookingStatus, BookingMove, BookingStatus][] = [
  ["requested", "accept", "confirmed"],
  ["requested", "decline", "declined"],
  ["requested", "expire", "expired"],
  ["confirmed", "start", "in_progress"],
  ["confirmed", "cancel", "cancelled"],
  ["confirmed", "client_no_show", "no_show_client"],
  ["confirmed", "firm_no_show", "no_show_firm"],
  ["in_progress", "complete", "completed"],
  ["completed", "refund", "refunded"],
  ["no_show_client", "refund", "refunded"],
];

describe("nextStatus (PRD 6)", () => {
  it.each(ALLOWED)("%s + %s → %s", (from, move, to) => {
    expect(nextStatus(from, move)).toBe(to);
  });

  it("throws for every other combination", () => {
    let refused = 0;
    for (const from of BOOKING_STATUSES) {
      for (const move of MOVES) {
        if (ALLOWED.some(([f, m]) => f === from && m === move)) continue;
        expect(() => nextStatus(from, move)).toThrow(IllegalMoveError);
        refused++;
      }
    }
    expect(refused).toBe(BOOKING_STATUSES.length * MOVES.length - ALLOWED.length);
  });

  it("has no way out of a finished status", () => {
    for (const from of ["declined", "expired", "cancelled", "no_show_firm", "refunded"] as const) {
      for (const move of MOVES) expect(() => nextStatus(from, move)).toThrow();
    }
  });

  it("cannot cancel once the appointment has started", () => {
    expect(() => nextStatus("in_progress", "cancel")).toThrow("in_progress booking cannot cancel");
  });
});
