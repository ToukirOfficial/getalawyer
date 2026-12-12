import { Inject, Injectable } from "@nestjs/common";
import {
  BOOKING_SOURCES,
  BOOKING_STATUS_LABELS,
  type ExportQuery,
  type FirmDashboardDto,
} from "@gal/shared";
import type { FirmUser } from "../common/decorators.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { csvCell } from "../rules/billing.js";
import { addDays, fromLondon, toLondon } from "../rules/london-time.js";

const MAX_ROWS = 20_000;
/** Bookings that never became an appointment are left out of the month's numbers. */
const NOT_COUNTED = ["cancelled", "declined", "expired"] as const;

const poundsCell = (pence: number): string => (pence / 100).toFixed(2);

/** The firm's month at a glance (P-27) and the bookings export (P-29). Owner and firm admin. */
@Injectable()
export class ReportsService {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  async dashboard(user: FirmUser, now = new Date()): Promise<FirmDashboardDto> {
    const month = toLondon(now).date.slice(0, 7);
    const first = `${month}-01`;
    const [year, monthNumber] = month.split("-").map(Number) as [number, number];
    const nextFirst =
      monthNumber === 12
        ? `${year + 1}-01-01`
        : `${year}-${String(monthNumber + 1).padStart(2, "0")}-01`;
    const bookings = await this.db.booking.findMany({
      where: {
        firmId: user.firmId,
        status: { notIn: [...NOT_COUNTED] },
        startsAt: { gte: fromLondon(first), lt: fromLondon(nextFirst) },
      },
      select: {
        startsAt: true,
        source: true,
        isNewClient: true,
        feePence: true,
        feeStatus: true,
        payment: { select: { amountPence: true, refundedPence: true } },
      },
    });
    const income = (booking: (typeof bookings)[number]) =>
      booking.payment ? booking.payment.amountPence - booking.payment.refundedPence : 0;
    const perDay = new Map<string, number>();
    for (const booking of bookings) {
      const date = toLondon(booking.startsAt).date;
      perDay.set(date, (perDay.get(date) ?? 0) + 1);
    }
    const days: FirmDashboardDto["days"] = [];
    for (let date = first; date < nextFirst; date = addDays(date, 1)) {
      days.push({ date, bookings: perDay.get(date) ?? 0 });
    }
    return {
      month,
      bookings: bookings.length,
      incomePence: bookings.reduce((sum, booking) => sum + income(booking), 0),
      newClients: bookings.filter((booking) => booking.isNewClient).length,
      feesPence: bookings
        .filter((booking) => booking.feeStatus !== "void")
        .reduce((sum, booking) => sum + booking.feePence, 0),
      bySource: BOOKING_SOURCES.map((source) => {
        const mine = bookings.filter((booking) => booking.source === source);
        return {
          source,
          bookings: mine.length,
          incomePence: mine.reduce((sum, booking) => sum + income(booking), 0),
        };
      }),
      days,
    };
  }

  /** Every booking with an appointment in the range, as CSV. Money in pounds. */
  async exportCsv(user: FirmUser, query: ExportQuery): Promise<string> {
    const bookings = await this.db.booking.findMany({
      where: {
        firmId: user.firmId,
        startsAt: { gte: fromLondon(query.from), lt: fromLondon(addDays(query.to, 1)) },
      },
      include: {
        payment: { select: { amountPence: true, refundedPence: true } },
        lawyer: { select: { member: { select: { user: { select: { name: true } } } } } },
      },
      orderBy: { startsAt: "asc" },
      take: MAX_ROWS,
    });
    const header = [
      "Reference",
      "Date",
      "Time",
      "Status",
      "Client",
      "Email",
      "Phone",
      "Service",
      "Lawyer",
      "How",
      "Source",
      "New client",
      "Price (GBP)",
      "Paid (GBP)",
      "Refunded (GBP)",
      "Fee (GBP)",
      "Fee status",
      "Booked on",
    ];
    const rows = bookings.map((booking) => {
      const when = toLondon(booking.startsAt);
      const time = `${String(Math.floor(when.minute / 60)).padStart(2, "0")}:${String(when.minute % 60).padStart(2, "0")}`;
      return [
        booking.reference,
        when.date,
        time,
        BOOKING_STATUS_LABELS[booking.status],
        booking.clientName,
        booking.clientEmail,
        booking.clientPhone,
        booking.serviceName,
        booking.lawyer.member.user.name,
        booking.mode,
        booking.source,
        booking.isNewClient ? "yes" : "no",
        poundsCell(booking.pricePence),
        poundsCell(booking.payment?.amountPence ?? 0),
        poundsCell(booking.payment?.refundedPence ?? 0),
        poundsCell(booking.feeStatus === "void" ? 0 : booking.feePence),
        booking.feeStatus,
        toLondon(booking.createdAt).date,
      ];
    });
    // The byte-order mark makes Excel read the file as UTF-8.
    const lines = [header, ...rows].map((row) => row.map(csvCell).join(","));
    return `${String.fromCharCode(0xfeff)}${lines.join("\r\n")}\r\n`;
  }
}
