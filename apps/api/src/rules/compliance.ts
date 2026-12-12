import { addDays, toLondon } from "./london-time.js";

const DAY_MS = 86_400_000;
/** The nightly job's day starts at 03:00 UK time (PRD W10). */
const RUN_HOUR = 3;

/**
 * The UK date the compliance job is working for. Before 03:00 it is still yesterday's run, so
 * a job that checks every hour acts once a day, at 03:00 or as soon after as the server is up.
 */
export function complianceDay(now: Date): string {
  const london = toLondon(now);
  return london.minute < RUN_HOUR * 60 ? addDays(london.date, -1) : london.date;
}

/** Whole days from `day` (YYYY-MM-DD) to a document's expiry date. 0 = it expires that day. */
export function daysUntil(day: string, expiresOn: Date): number {
  return Math.round(
    (Date.parse(`${expiresOn.toISOString().slice(0, 10)}T00:00:00Z`) -
      Date.parse(`${day}T00:00:00Z`)) /
      DAY_MS,
  );
}

/**
 * Which expiry reminder is due, if any: 30 days before, then 7 days before. A job that missed
 * a day still sends the one it owes, once.
 */
export function reminderDue(
  daysLeft: number,
  sent: { thirty: boolean; seven: boolean },
): "thirty" | "seven" | null {
  if (daysLeft < 0) return null;
  if (daysLeft <= 7) return sent.seven ? null : "seven";
  if (daysLeft <= 30) return sent.thirty ? null : "thirty";
  return null;
}
