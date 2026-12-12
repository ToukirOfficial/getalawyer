"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  BOOKING_SOURCE_LABELS,
  BOOKING_SOURCES,
  BOOKING_STATUS_LABELS,
  BOOKING_STATUSES,
  type BookingRowDto,
  type FirmLawyerDto,
  type Page,
} from "@gal/shared";
import { formatShortDay, formatTime, shiftDay, ukDay } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";
import { PageHeader, useMe } from "@/components/app-shell";
import { BookingRow } from "@/components/booking-rows";
import { ExportBookings } from "@/components/firm-billing";
import { Pager } from "@/components/pager";
import { EmptyState, ErrorState, LoadingBlock } from "@/components/states";
import { BookingStatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

type View = "list" | "day" | "week";
const VIEWS: [View, string][] = [
  ["list", "List"],
  ["day", "Day"],
  ["week", "Week"],
];
const selectClass = "[&_select]:h-11 [&_select]:text-base";

function List({ lawyerId }: { lawyerId: string }) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [source, setSource] = useState("");
  const [from, setFrom] = useState("");
  const query = new URLSearchParams({
    page: String(page),
    ...(lawyerId ? { lawyerId } : {}),
    ...(status ? { status } : {}),
    ...(source ? { source } : {}),
    ...(from ? { from } : {}),
  });
  const list = useApi<Page<BookingRowDto>>(`/portal/bookings?${query}`);
  const filtered = Boolean(lawyerId || status || source || from);
  const change = (apply: () => void) => {
    apply();
    setPage(1);
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <NativeSelect
          aria-label="Filter by status"
          value={status}
          onChange={(e) => change(() => setStatus(e.target.value))}
          className={selectClass}
        >
          <NativeSelectOption value="">Any status</NativeSelectOption>
          {BOOKING_STATUSES.map((one) => (
            <NativeSelectOption key={one} value={one}>
              {BOOKING_STATUS_LABELS[one]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label="Filter by where it came from"
          value={source}
          onChange={(e) => change(() => setSource(e.target.value))}
          className={selectClass}
        >
          <NativeSelectOption value="">Any source</NativeSelectOption>
          {BOOKING_SOURCES.map((one) => (
            <NativeSelectOption key={one} value={one}>
              {BOOKING_SOURCE_LABELS[one]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          From
          <Input
            type="date"
            value={from}
            onChange={(e) => change(() => setFrom(e.target.value))}
            className="h-11 w-40 text-base md:text-base"
          />
        </label>
      </div>
      {list.error ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : !list.data ? (
        <LoadingBlock />
      ) : list.data.items.length === 0 ? (
        filtered ? (
          <EmptyState title="Nothing matches">Try other filters.</EmptyState>
        ) : (
          <EmptyState title="No bookings yet">
            Bookings appear here as soon as a client books one of your services.
          </EmptyState>
        )
      ) : (
        <>
          <div className="overflow-hidden rounded-xl border bg-card">
            <p className="border-b bg-muted/50 px-4 py-2.5 text-sm font-medium text-muted-foreground">
              {list.data.total} {list.data.total === 1 ? "booking" : "bookings"}, newest first
            </p>
            <ul className="divide-y">
              {list.data.items.map((booking) => (
                <BookingRow key={booking.id} booking={booking} />
              ))}
            </ul>
          </div>
          <Pager page={list.data} onPage={setPage} />
        </>
      )}
      <ExportBookings />
    </>
  );
}

/** P-24: a day or a week of bookings, each day in time order. */
function Calendar({
  days,
  lawyerId,
  showLawyer,
}: {
  days: 1 | 7;
  lawyerId: string;
  /** Off when every booking is the viewer's own: a lawyer, or an individual lawyer. */
  showLawyer: boolean;
}) {
  const [today] = useState(() => ukDay(new Date()));
  const [first, setFirst] = useState(today);
  const query = new URLSearchParams({
    from: first,
    days: String(days),
    ...(lawyerId ? { lawyerId } : {}),
  });
  const bookings = useApi<BookingRowDto[]>(`/portal/bookings/calendar?${query}`);
  const shown = Array.from({ length: days }, (_, index) => shiftDay(first, index));
  const last = shown[shown.length - 1]!;

  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="icon-lg"
            className="size-11"
            aria-label={days === 1 ? "Day before" : "Week before"}
            onClick={() => setFirst(shiftDay(first, -days))}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <Button
            variant="outline"
            size="icon-lg"
            className="size-11"
            aria-label={days === 1 ? "Day after" : "Week after"}
            onClick={() => setFirst(shiftDay(first, days))}
          >
            <ChevronRight aria-hidden />
          </Button>
          <Button
            variant="outline"
            className="h-11"
            disabled={first === today}
            onClick={() => setFirst(today)}
          >
            Today
          </Button>
        </div>
        <p className="text-sm font-medium" aria-live="polite">
          {formatShortDay(first).weekday} {formatShortDay(first).date}
          {days > 1 ? ` to ${formatShortDay(last).weekday} ${formatShortDay(last).date}` : ""}
        </p>
      </div>
      {bookings.error ? (
        <ErrorState error={bookings.error} onRetry={bookings.reload} />
      ) : !bookings.data ? (
        <LoadingBlock />
      ) : (
        <div className={cn("grid gap-3", days > 1 && "md:grid-cols-2 xl:grid-cols-7 xl:gap-2")}>
          {shown.map((day) => {
            const list = bookings.data!.filter((booking) => ukDay(booking.startsAt) === day);
            const label = formatShortDay(day);
            return (
              <section
                key={day}
                aria-label={`${label.weekday} ${label.date}`}
                className={cn(
                  "flex flex-col overflow-hidden rounded-xl border bg-card",
                  days > 1 && "md:min-h-28",
                )}
              >
                <h2
                  className={cn(
                    "flex items-baseline justify-between gap-2 border-b px-3 py-2 font-sans text-sm font-semibold",
                    day === today ? "bg-primary text-primary-foreground" : "bg-muted/50",
                  )}
                >
                  {label.weekday}
                  <span className="font-normal opacity-80">{label.date}</span>
                </h2>
                {list.length === 0 ? (
                  <p className="px-3 py-2.5 text-sm text-muted-foreground md:py-4">
                    Nothing booked
                  </p>
                ) : (
                  <ul className="grid gap-1.5 p-1.5">
                    {list.map((booking) => (
                      <li key={booking.id}>
                        <Link
                          href={`/portal/bookings/${booking.id}`}
                          className="grid gap-0.5 rounded-lg border-l-[3px] border-primary bg-secondary/60 px-2.5 py-2 text-sm outline-none transition-colors hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/50"
                        >
                          <span className="font-semibold tabular-nums">
                            {formatTime(booking.startsAt)} to {formatTime(booking.endsAt)}
                          </span>
                          <span className="truncate">{booking.clientName}</span>
                          <span className="truncate text-muted-foreground">
                            {!showLawyer
                              ? booking.serviceName
                              : days === 1
                                ? `${booking.serviceName}, ${booking.lawyer.name}`
                                : booking.lawyer.name}
                          </span>
                          {booking.status !== "confirmed" ? (
                            <span className="mt-1">
                              <BookingStatusBadge status={booking.status} />
                            </span>
                          ) : null}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}

export default function BookingsPage() {
  const me = useMe();
  const manager = me.role !== "lawyer";
  const individual = me.firm?.accountType === "individual";
  const [view, setView] = useState<View>("list");
  const [lawyerId, setLawyerId] = useState("");
  const lawyers = useApi<FirmLawyerDto[]>(manager ? "/portal/lawyers" : null);

  return (
    <>
      <PageHeader
        title="Bookings"
        action={
          <div className="flex flex-wrap gap-2">
            {manager && (lawyers.data?.length ?? 0) > 1 ? (
              <NativeSelect
                aria-label="Filter by lawyer"
                value={lawyerId}
                onChange={(e) => setLawyerId(e.target.value)}
                className={selectClass}
              >
                <NativeSelectOption value="">Every lawyer</NativeSelectOption>
                {lawyers.data!.map((lawyer) => (
                  <NativeSelectOption key={lawyer.id} value={lawyer.id}>
                    {lawyer.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            ) : null}
            <div role="group" aria-label="View" className="flex rounded-lg border bg-muted p-0.5">
              {VIEWS.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={view === key}
                  onClick={() => setView(key)}
                  className={cn(
                    "h-9 rounded-md px-3.5 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                    view === key
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        }
      >
        {individual
          ? "Every appointment clients have booked with you."
          : manager
            ? "Every appointment clients have booked with your firm."
            : "Your appointments."}
      </PageHeader>
      {view === "list" ? (
        <List key={lawyerId} lawyerId={lawyerId} />
      ) : (
        <Calendar
          key={view}
          days={view === "day" ? 1 : 7}
          lawyerId={lawyerId}
          showLawyer={manager && !individual}
        />
      )}
    </>
  );
}
