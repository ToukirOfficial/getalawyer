import Link from "next/link";
import { ChevronRight, MapPin, Phone, Video } from "lucide-react";
import { type BookingRowDto, SERVICE_MODE_LABELS } from "@gal/shared";
import { formatDayTime, formatTime } from "@/lib/format";
import { BookingStatusBadge } from "./status-badge";

export const MODE_ICONS = { video: Video, phone: Phone, in_person: MapPin } as const;

/** One booking in a list: when, who, what, with whom, and its status. */
export function BookingRow({
  booking,
  showDay = true,
  base = "/portal/bookings",
  firmName,
}: {
  booking: BookingRowDto;
  showDay?: boolean;
  /** Where the row leads: the portal or the admin panel. */
  base?: string;
  /** Shown in the admin panel, where bookings of every firm are listed. */
  firmName?: string;
}) {
  const Icon = MODE_ICONS[booking.mode];
  return (
    <li>
      <Link
        href={`${base}/${booking.id}`}
        className="flex min-h-16 items-center gap-3 px-4 py-3 outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted/60"
      >
        {/* On a phone the time sits above the name, so neither is cut short. */}
        <span className="grid min-w-0 flex-1 gap-0.5 sm:flex sm:items-center sm:gap-3">
          <span className="text-sm font-medium tabular-nums sm:w-36 sm:shrink-0">
            {showDay ? formatDayTime(booking.startsAt) : formatTime(booking.startsAt)}
          </span>
          <span className="min-w-0 sm:flex-1">
            <span className="block truncate font-medium">{booking.clientName}</span>
            <span className="flex items-center gap-1.5 truncate text-sm text-muted-foreground">
              <Icon className="size-3.5 shrink-0" aria-hidden />
              <span className="sr-only">{SERVICE_MODE_LABELS[booking.mode]}:</span>
              <span className="truncate">
                {booking.serviceName}, {booking.lawyer.name}
                {firmName ? `, ${firmName}` : ""}
              </span>
            </span>
          </span>
        </span>
        <BookingStatusBadge status={booking.status} />
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
    </li>
  );
}
