import type { BookingStatus, FeeStatus, FeeType } from "@gal/shared";

const HOUR = 3_600_000;

export interface CancelInput {
  by: "client" | "firm" | "admin";
  now: Date;
  startsAt: Date;
  /** The firm's cut-off when the booking was made (PRD 5.6). */
  cutoffHours: number;
  /** What the client has paid and not yet had back. */
  paidPence: number;
  /** Our fee taken from that payment and not yet given back. */
  feeHeldPence: number;
}

export interface CancelDecision {
  /** Back to the client. */
  refundPence: number;
  /** Our fee given back: to the client inside a refund, or to the firm when it keeps the money. */
  feeBackPence: number;
  /** A client cancelling in time: nothing is lost. */
  inTime: boolean;
}

/** The last moment a client can cancel or move the appointment for free. */
export const freeUntil = (startsAt: Date, cutoffHours: number): Date =>
  new Date(startsAt.getTime() - cutoffHours * HOUR);

/**
 * PRD 5.6. The firm (or an admin) cancelling always refunds in full. A client gets everything
 * back up to the cut-off and nothing after it. A cancelled booking never carries our fee
 * (PRD 5.8.5), so whatever fee was taken goes back whoever keeps the money.
 */
export function decideCancel(input: CancelInput): CancelDecision {
  const inTime =
    input.by !== "client" ||
    input.now.getTime() <= freeUntil(input.startsAt, input.cutoffHours).getTime();
  return {
    refundPence: inTime ? input.paidPence : 0,
    feeBackPence: input.feeHeldPence,
    inTime,
  };
}

/**
 * A refund gives back the same share of our fee, rounded down to the penny, and never more
 * than is still held. Refunding everything that is left gives back all of the fee that is left.
 */
export function feeShareOfRefund(input: {
  /** What the client originally paid. */
  amountPence: number;
  /** What the client still has paid, before this refund. */
  paidPence: number;
  /** Our fee on the original payment. */
  applicationFeePence: number;
  feeHeldPence: number;
  refundPence: number;
}): number {
  if (input.refundPence >= input.paidPence) return input.feeHeldPence;
  if (input.amountPence <= 0) return 0;
  const share = Math.floor((input.applicationFeePence * input.refundPence) / input.amountPence);
  return Math.min(share, input.feeHeldPence);
}

/**
 * PRD 5.8.5: the fee is earned only when the firm keeps the client's money (completed, or the
 * client did not come to a paid booking) or, for a free booking, when it is completed.
 */
export function feeStatusFor(input: {
  status: BookingStatus;
  feeType: FeeType;
  /** What the client has paid and not had back. */
  paidPence: number;
}): FeeStatus {
  if (input.feeType === "none") return "void";
  switch (input.status) {
    case "requested":
    case "confirmed":
    case "in_progress":
      return "pending";
    case "completed":
      return "earned";
    case "no_show_client":
    case "refunded":
      return input.paidPence > 0 ? "earned" : "void";
    default:
      return "void";
  }
}

/** Monday to Friday only. Bank holidays are not known here. */
export function addWorkingDays(from: Date, days: number): Date {
  const date = new Date(from);
  let left = days;
  while (left > 0) {
    date.setUTCDate(date.getUTCDate() + 1);
    const weekday = date.getUTCDay();
    if (weekday !== 0 && weekday !== 6) left--;
  }
  return date;
}
