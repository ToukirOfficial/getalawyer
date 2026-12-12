const dateTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const dateOnly = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** Times are stored in UTC and always shown in UK time. */
export const formatDateTime = (iso: string): string => dateTime.format(new Date(iso));
export const formatDate = (iso: string): string => dateOnly.format(new Date(iso));

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (
    (parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")
  ).toUpperCase();
}

/** 6000 → "£60", 6050 → "£60.50". Money is always whole pence. */
export function formatPounds(pence: number): string {
  return `£${(pence / 100).toFixed(pence % 100 === 0 ? 0 : 2)}`;
}

/** What a person typed as pounds → pence, or null if it is not an amount. */
export function toPence(text: string): number | null {
  const clean = text.replace(/[£,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

const dayAndTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
/** "Fri 4 Dec, 09:00" in UK time. */
export const formatDayTime = (iso: string): string => dayAndTime.format(new Date(iso));

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`;
}

/** "£180 · £50 deposit", "£60" or "Free". */
export function priceLine(service: {
  priceType: "paid" | "free" | "deposit";
  pricePence: number;
  depositPence: number | null;
}): string {
  if (service.priceType === "free") return "Free";
  if (service.priceType === "deposit") {
    return `${formatPounds(service.pricePence)} · ${formatPounds(service.depositPence ?? 0)} deposit`;
  }
  return formatPounds(service.pricePence);
}

const timeOnly = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  hour: "2-digit",
  minute: "2-digit",
});
const longDay = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const ukDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" });

/** "09:00" in UK time. */
export const formatTime = (iso: string): string => timeOnly.format(new Date(iso));
/** "Friday 4 December 2026" in UK time. */
export const formatLongDay = (iso: string): string => longDay.format(new Date(iso));
/** The UK calendar day of a moment, as YYYY-MM-DD. */
export const ukDay = (when: Date | string): string => ukDate.format(new Date(when));
/** A UK calendar day moved by some days. Works on the date alone, so clocks changing is safe. */
export function shiftDay(day: string, days: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
/** "Fri 4 Dec" for a YYYY-MM-DD day. */
export function formatShortDay(day: string): { weekday: string; date: string } {
  const date = new Date(`${day}T12:00:00Z`);
  return {
    weekday: date.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" }),
    date: date.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }),
  };
}
