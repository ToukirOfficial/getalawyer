import { PRESENCE_IDLE_MINUTES, type PresenceStatus } from "@gal/shared";

/**
 * A talk-now booking keeps the lawyer's time for the minutes bought plus this long: the
 * 60 seconds to accept and the 3 minutes to join, rounded up. The call itself, which starts
 * when both have joined, then always fits inside the time that was kept.
 */
export const RESERVE_MINUTES = 5;

/** What the presence store keeps for a lawyer who is not offline. */
export interface PresenceEntry {
  status: "online" | "busy";
  /** When the lawyer's app last said it was open. */
  seenAt: number;
}

/**
 * PRD 5.3: 15 minutes with the app closed means offline. A busy lawyer stays busy: the
 * request or call in hand decides when that ends, not the heartbeat.
 */
export function presenceStatus(entry: PresenceEntry | null, now: number): PresenceStatus {
  if (!entry) return "offline";
  if (entry.status === "busy") return "busy";
  return now - entry.seenAt > PRESENCE_IDLE_MINUTES * 60_000 ? "offline" : "online";
}

/** PRD 5.3: every reason a lawyer cannot go online, in words for the lawyer. Empty = allowed. */
export function onlineBlockers(input: {
  firmApproved: boolean;
  lawyerApproved: boolean;
  payoutsReady: boolean;
  insuranceInDate: boolean;
  certificateInDate: boolean;
  hasPrice: boolean;
}): string[] {
  return [
    ...(input.firmApproved ? [] : ["Your firm is not approved yet."]),
    ...(input.lawyerApproved ? [] : ["Your lawyer profile is not approved yet."]),
    ...(input.payoutsReady ? [] : ["Your firm has not finished setting up payouts."]),
    ...(input.insuranceInDate ? [] : ["Your firm's insurance document is missing or out of date."]),
    ...(input.certificateInDate ? [] : ["Your practising certificate is missing or out of date."]),
    ...(input.hasPrice ? [] : ["Your firm has not switched on any talk-now price."]),
  ];
}
