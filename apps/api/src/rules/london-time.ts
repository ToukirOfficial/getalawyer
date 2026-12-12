/**
 * UK wall-clock time. Working hours are "9 to 5 in the UK" all year, so they are turned into
 * exact moments here, with the clock change handled. No clock is read: everything is passed in.
 */
const TIME_ZONE = "Europe/London";

const formatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

export interface LondonTime {
  /** The UK calendar date, YYYY-MM-DD. */
  date: string;
  /** 0 = Monday … 6 = Sunday. */
  weekday: number;
  /** Minutes since UK midnight. */
  minute: number;
}

export function toLondon(moment: Date): LondonTime {
  const parts: Record<string, string> = {};
  for (const part of formatter.formatToParts(moment)) parts[part.type] = part.value;
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  // The weekday of a calendar date does not depend on the time zone.
  const weekday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  return { date, weekday, minute: Number(parts.hour) * 60 + Number(parts.minute) };
}

/** The exact moment of a UK date and minute of the day. */
export function fromLondon(date: string, minute = 0): Date {
  const asUtc = Date.parse(`${date}T00:00:00Z`) + minute * 60_000;
  // UK time is UTC or UTC+1: try both and keep the one that reads back correctly.
  for (const offset of [0, 60]) {
    const candidate = new Date(asUtc - offset * 60_000);
    const back = toLondon(candidate);
    if (back.date === date && back.minute === minute) return candidate;
  }
  // A time skipped by the spring clock change (01:00–01:59): use the hour after.
  return new Date(asUtc);
}

/** The UK date `days` after a UK date. */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
