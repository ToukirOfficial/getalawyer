"use client";

import { useState } from "react";
import Link from "next/link";
import { MapPin, Phone, Video } from "lucide-react";
import { type MyDayDto, SERVICE_MODE_LABELS } from "@gal/shared";
import { formatLongDay, formatTime } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { PageHeader, useMe } from "@/components/app-shell";
import { MODE_ICONS } from "@/components/booking-rows";
import { EmptyState, ErrorState, LoadingBlock } from "@/components/states";
import { BookingStatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";

/** P-23: today's appointments in time order, with the one button each one needs. */
export default function MyDayPage() {
  const me = useMe();
  const day = useApi<MyDayDto>("/portal/my-day");
  const [now] = useState(() => Date.now());
  if (day.error) return <ErrorState error={day.error} onRetry={day.reload} />;
  if (!day.data) return <LoadingBlock rows={4} />;
  const { bookings, date } = day.data;
  const next = bookings.find((booking) => new Date(booking.endsAt).getTime() > now);

  return (
    <>
      <PageHeader title="My day">
        {formatLongDay(`${date}T12:00:00Z`)}.{" "}
        {bookings.length === 0
          ? "Nothing booked."
          : `${bookings.length} ${bookings.length === 1 ? "appointment" : "appointments"}${
              me.role === "lawyer" ? "" : " across the firm"
            }.`}
      </PageHeader>
      {bookings.length === 0 ? (
        <EmptyState
          title="No appointments today"
          action={
            <Link href="/portal/bookings" className={buttonVariants({ variant: "outline" })}>
              See all bookings
            </Link>
          }
        >
          New bookings for today appear here straight away.
        </EmptyState>
      ) : (
        <ol className="grid gap-3">
          {bookings.map((booking) => {
            const Icon = MODE_ICONS[booking.mode];
            const over = new Date(booking.endsAt).getTime() <= now;
            return (
              <li
                key={booking.id}
                className={
                  booking === next
                    ? "rounded-xl border border-primary bg-card ring-1 ring-primary"
                    : over
                      ? "rounded-xl border bg-card opacity-70"
                      : "rounded-xl border bg-card"
                }
              >
                <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
                  <p className="w-28 shrink-0">
                    <span className="block font-heading text-2xl font-semibold tabular-nums">
                      {formatTime(booking.startsAt)}
                    </span>
                    <span className="text-sm text-muted-foreground tabular-nums">
                      to {formatTime(booking.endsAt)}
                    </span>
                  </p>
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {booking.clientName}
                      {booking === next ? (
                        <span className="text-sm font-normal text-primary">Next</span>
                      ) : null}
                      {booking.status !== "confirmed" ? (
                        <BookingStatusBadge status={booking.status} />
                      ) : null}
                    </p>
                    <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                      <Icon className="size-3.5 shrink-0" aria-hidden />
                      {SERVICE_MODE_LABELS[booking.mode]}, {booking.serviceName}
                      {me.role === "lawyer" ? "" : `, ${booking.lawyer.name}`}
                    </p>
                    {booking.officeAddress ? (
                      <p className="text-sm text-muted-foreground">{booking.officeAddress}</p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {booking.mode === "phone" ? (
                      <a
                        href={`tel:${booking.clientPhone}`}
                        className={buttonVariants({ size: "touch" })}
                      >
                        <Phone aria-hidden /> Call {booking.clientPhone}
                      </a>
                    ) : null}
                    {booking.mode === "video" &&
                    me.lawyer?.id === booking.lawyer.id &&
                    ["confirmed", "in_progress"].includes(booking.status) ? (
                      <Link
                        href={`/portal/bookings/${booking.id}/call`}
                        className={buttonVariants({ size: "touch" })}
                      >
                        <Video aria-hidden /> Call room
                      </Link>
                    ) : null}
                    {booking.mode === "in_person" && booking.mapUrl ? (
                      <a
                        href={booking.mapUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={buttonVariants({ size: "touch" })}
                      >
                        <MapPin aria-hidden /> Open in maps
                      </a>
                    ) : null}
                    <Link
                      href={`/portal/bookings/${booking.id}`}
                      className={buttonVariants({ variant: "outline", size: "touch" })}
                    >
                      Open booking
                    </Link>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
