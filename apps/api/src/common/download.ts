import type { Response } from "express";

/** Marks a reply as an .ics download. Called only once the file exists, so errors stay JSON. */
export function sendCalendar(res: Response, filename: string): void {
  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
}
