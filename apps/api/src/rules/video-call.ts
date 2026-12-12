/** PRD 5.5.5: the room opens this long before the start time. */
export const CALL_OPENS_MINUTES = 10;

export type CallPhase = "early" | "open" | "over";

/** The room can be joined from 10 minutes before the start until the booked end time. */
export function callPhase(input: { startsAt: Date; endsAt: Date; now: Date }): CallPhase {
  const opensAt = input.startsAt.getTime() - CALL_OPENS_MINUTES * 60_000;
  if (input.now.getTime() < opensAt) return "early";
  if (input.now.getTime() >= input.endsAt.getTime()) return "over";
  return "open";
}

export type NoShow = "wait" | "none" | "client_no_show" | "firm_no_show";

/**
 * PRD 5.7 for a video appointment. Nothing is decided until the waiting time after the start
 * has passed. If the lawyer is missing it is the firm's no-show, also when nobody came, so the
 * client is never charged for a call the lawyer did not attend.
 */
export function decideNoShow(input: {
  startsAt: Date;
  now: Date;
  waitMinutes: number;
  clientJoined: boolean;
  lawyerJoined: boolean;
}): NoShow {
  if (input.clientJoined && input.lawyerJoined) return "none";
  if (input.now.getTime() < input.startsAt.getTime() + input.waitMinutes * 60_000) return "wait";
  return input.lawyerJoined ? "client_no_show" : "firm_no_show";
}
