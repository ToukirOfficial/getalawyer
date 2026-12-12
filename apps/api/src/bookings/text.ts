/** Small pieces of wording shared by everything that writes to people about a booking. */
const WHEN = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** "Friday 4 December 2026 at 09:00", in UK time. */
export const when = (date: Date): string => WHEN.format(date);
export const pounds = (pence: number): string => `£${(pence / 100).toFixed(2)}`;
export const SIGN_OFF = [
  "Get A Lawyer is a marketplace, not a law firm. Your legal advice comes from the firm.",
  "If you or someone else is in immediate danger, call 999.",
];
