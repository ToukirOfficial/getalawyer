import { FEE_APPEAL_DAYS, type FeeStatus, type FeeType, INVOICE_RETRY_DAYS } from "@gal/shared";
import { toLondon } from "./london-time.js";

const DAY_MS = 86_400_000;

/** The UK month before the one `now` is in, as YYYY-MM: the month an invoice built now is for. */
export function invoicePeriod(now: Date): string {
  const [year, month] = toLondon(now).date.split("-").map(Number) as [number, number];
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, "0")}`;
}

/** GAL-YYYYMM-0001. */
export const invoiceNumber = (period: string, sequence: number): string =>
  `GAL-${period.replace("-", "")}-${String(sequence).padStart(4, "0")}`;

/**
 * PRD 5.8.7: a failed charge is tried again 3 and 7 days after the invoice date.
 * Null = no tries left: the invoice is unpaid and the firm is hidden from the marketplace.
 */
export function nextAttemptAt(createdAt: Date, failedAttempts: number): Date | null {
  const days = INVOICE_RETRY_DAYS[failedAttempts - 1];
  return days === undefined ? null : new Date(createdAt.getTime() + days * DAY_MS);
}

/** PRD 5.8.8: "Already my client" is for a new-client fee, once, within 14 days of the booking. */
export function canAppeal(input: {
  feeType: FeeType;
  feeStatus: FeeStatus;
  bookedAt: Date;
  hasAppeal: boolean;
  now: Date;
}): boolean {
  return (
    input.feeType === "new_client" &&
    input.feeStatus !== "void" &&
    !input.hasAppeal &&
    input.now.getTime() - input.bookedAt.getTime() <= FEE_APPEAL_DAYS * DAY_MS
  );
}

/**
 * One CSV cell. Quotes are doubled, and a value a spreadsheet would run as a formula
 * (it starts with = + - @, a tab or a return) gets a leading apostrophe.
 */
export function csvCell(value: string | number | null): string {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}
