import { describe, expect, it } from "vitest";
import { callPhase, decideNoShow } from "./video-call.js";

const startsAt = new Date("2026-12-10T10:00:00Z");
const endsAt = new Date("2026-12-10T10:30:00Z");
const at = (time: string) => new Date(`2026-12-10T${time}Z`);

describe("callPhase (the room opens 10 minutes before and closes at the end time)", () => {
  it.each([
    ["09:49:59", "early"],
    ["09:50:00", "open"],
    ["10:00:00", "open"],
    ["10:29:59", "open"],
    ["10:30:00", "over"],
    ["11:00:00", "over"],
  ] as const)("%s → %s", (time, phase) => {
    expect(callPhase({ startsAt, endsAt, now: at(time) })).toBe(phase);
  });
});

describe("decideNoShow (PRD 5.7, 10 minutes after the start)", () => {
  const CASES: [string, string, boolean, boolean, string][] = [
    // name, time, client joined, lawyer joined, result
    ["both there before the start", "09:55:00", true, true, "none"],
    ["both there, long after", "10:20:00", true, true, "none"],
    ["nobody yet, 9 minutes in", "10:09:59", false, false, "wait"],
    ["only the client, 9 minutes in", "10:09:59", true, false, "wait"],
    ["only the lawyer, 9 minutes in", "10:09:59", false, true, "wait"],
    ["only the client, 10 minutes in", "10:10:00", true, false, "firm_no_show"],
    ["only the lawyer, 10 minutes in", "10:10:00", false, true, "client_no_show"],
    ["nobody, 10 minutes in: the client is not charged", "10:10:00", false, false, "firm_no_show"],
  ];
  it.each(CASES)("%s", (_name, time, clientJoined, lawyerJoined, result) => {
    expect(
      decideNoShow({ startsAt, now: at(time), waitMinutes: 10, clientJoined, lawyerJoined }),
    ).toBe(result);
  });

  it("uses the waiting time the admin has set", () => {
    const input = { startsAt, now: at("10:05:00"), clientJoined: true, lawyerJoined: false };
    expect(decideNoShow({ ...input, waitMinutes: 5 })).toBe("firm_no_show");
    expect(decideNoShow({ ...input, waitMinutes: 15 })).toBe("wait");
  });
});
