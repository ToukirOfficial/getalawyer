import type { BookingStatus } from "@gal/shared";

/** Everything that can happen to a booking. */
export type BookingMove =
  | "accept"
  | "decline"
  | "expire"
  | "start"
  | "complete"
  | "cancel"
  | "client_no_show"
  | "firm_no_show"
  | "refund";

/** PRD section 6: only these moves exist. */
const MOVES: Record<BookingStatus, Partial<Record<BookingMove, BookingStatus>>> = {
  requested: { accept: "confirmed", decline: "declined", expire: "expired" },
  confirmed: {
    start: "in_progress",
    cancel: "cancelled",
    client_no_show: "no_show_client",
    firm_no_show: "no_show_firm",
  },
  in_progress: { complete: "completed" },
  completed: { refund: "refunded" },
  no_show_client: { refund: "refunded" },
  declined: {},
  expired: {},
  cancelled: {},
  no_show_firm: {},
  refunded: {},
};

export class IllegalMoveError extends Error {
  constructor(
    public readonly from: BookingStatus,
    public readonly move: BookingMove,
  ) {
    super(`A ${from} booking cannot ${move.replaceAll("_", " ")}`);
  }
}

/** The one place a booking's status changes. Any move not in PRD 6 throws. */
export function nextStatus(current: BookingStatus, move: BookingMove): BookingStatus {
  const next = MOVES[current][move];
  if (!next) throw new IllegalMoveError(current, move);
  return next;
}

/** Statuses that hold the lawyer's time: nothing else can be booked over them. */
export const LIVE_STATUSES = ["requested", "confirmed", "in_progress"] as const;

/**
 * An earlier booking in one of these does not make someone a returning client: the client
 * never got anything from the firm (plan.md open question 1).
 */
export const NOT_A_CLIENT_STATUSES = ["cancelled", "declined", "expired", "no_show_firm"] as const;
