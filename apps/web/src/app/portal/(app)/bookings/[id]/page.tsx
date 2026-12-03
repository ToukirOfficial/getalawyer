"use client";

import { use } from "react";
import Link from "next/link";
import { ArrowLeft, Mail, Phone } from "lucide-react";
import {
  BOOKING_SOURCE_LABELS,
  type BookingDetailDto,
  FEE_TYPE_LABELS,
  SERVICE_MODE_LABELS,
} from "@gal/shared";
import { formatDateTime, formatLongDay, formatPounds, formatTime } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { MODE_ICONS } from "@/components/booking-rows";
import { ErrorState, LoadingBlock } from "@/components/states";
import { BookingStatusBadge, Pill } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border bg-card">
      <h2 className="border-b bg-muted/50 px-4 py-2.5 font-sans text-sm font-semibold">{title}</h2>
      <dl className="divide-y text-sm">{children}</dl>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-4 px-4 py-3">
      <dt className="w-28 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1 break-words">{children}</dd>
    </div>
  );
}

const EVENTS: Record<string, string> = { booked: "Booked" };

/** How the fee reaches us, in the firm's words. */
function feeNote(booking: BookingDetailDto): string {
  if (booking.feeType === "none") {
    return booking.source === "firm_link"
      ? "Free bookings through your own link carry no fee."
      : "This client has booked your firm before, so there is no fee.";
  }
  const parts = [
    booking.applicationFeePence > 0
      ? `${formatPounds(booking.applicationFeePence)} taken from the client's payment`
      : null,
    booking.invoiceFeePence > 0
      ? `${formatPounds(booking.invoiceFeePence)} on your monthly invoice`
      : null,
  ].filter(Boolean);
  return `${parts.join(", ")}. Only charged if the appointment goes ahead.`;
}

export default function BookingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const state = useApi<BookingDetailDto>(`/portal/bookings/${id}`);
  if (state.error) return <ErrorState error={state.error} onRetry={state.reload} />;
  if (!state.data) return <LoadingBlock rows={6} />;
  const booking = state.data;
  const Icon = MODE_ICONS[booking.mode];

  return (
    <>
      <Link
        href="/portal/bookings"
        className={buttonVariants({ variant: "ghost", className: "mb-3 -ml-2.5 h-10 px-2.5" })}
      >
        <ArrowLeft aria-hidden /> Bookings
      </Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3 border-b pb-5">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{booking.clientName}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {booking.serviceName} with {booking.lawyer.name}, reference{" "}
            <span className="tabular-nums">{booking.reference}</span>
          </p>
        </div>
        <BookingStatusBadge status={booking.status} />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="Appointment">
          <Row label="When">
            <span className="font-medium">{formatLongDay(booking.startsAt)}</span>
            <br />
            {formatTime(booking.startsAt)} to {formatTime(booking.endsAt)} UK time
          </Row>
          <Row label="How">
            <span className="inline-flex items-center gap-1.5">
              <Icon className="size-4 text-primary" aria-hidden />
              {SERVICE_MODE_LABELS[booking.mode]}
            </span>
            {booking.officeAddress ? (
              <span className="block text-muted-foreground">{booking.officeAddress}</span>
            ) : null}
          </Row>
          <Row label="Lawyer">{booking.lawyer.name}</Row>
          <Row label="Came from">{BOOKING_SOURCE_LABELS[booking.source]}</Row>
          <Row label="Booked on">{formatDateTime(booking.createdAt)}</Row>
        </Card>

        <Card title="Client">
          <Row label="Name">
            <span className="mr-2 font-medium">{booking.clientName}</span>
            <Pill
              label={booking.isNewClient ? "New client" : "Returning client"}
              tone={booking.isNewClient ? "good" : "quiet"}
            />
          </Row>
          <Row label="Phone">
            <a
              href={`tel:${booking.clientPhone}`}
              className="inline-flex items-center gap-1.5 underline underline-offset-4"
            >
              <Phone className="size-3.5" aria-hidden />
              {booking.clientPhone}
            </a>
          </Row>
          <Row label="Email">
            <a
              href={`mailto:${booking.clientEmail}`}
              className="inline-flex items-center gap-1.5 underline underline-offset-4"
            >
              <Mail className="size-3.5" aria-hidden />
              {booking.clientEmail}
            </a>
          </Row>
          <Row label="About">
            {booking.summary ? (
              <span className="whitespace-pre-line">{booking.summary}</span>
            ) : (
              <span className="text-muted-foreground">The client did not add a note.</span>
            )}
          </Row>
        </Card>

        <Card title="Payment and fee">
          <Row label="Price">
            {booking.priceType === "free" ? "Free" : formatPounds(booking.pricePence)}
          </Row>
          {booking.payment ? (
            <Row label="Paid online">
              {formatPounds(booking.payment.amountPence)}
              {booking.priceType === "deposit" ? " deposit" : ""}
              {booking.payment.refundedPence > 0
                ? `, ${formatPounds(booking.payment.refundedPence)} refunded`
                : ""}
            </Row>
          ) : null}
          {booking.priceType === "deposit" ? (
            <Row label="Still to pay">
              {formatPounds(booking.pricePence - booking.chargedPence)}, to your firm directly
            </Row>
          ) : null}
          <Row label="Our fee">
            <span className="font-medium">
              {FEE_TYPE_LABELS[booking.feeType]}
              {booking.feePence > 0 ? `: ${formatPounds(booking.feePence)}` : ""}
            </span>
            <span className="block text-muted-foreground">{feeNote(booking)}</span>
          </Row>
        </Card>

        <Card title="Timeline">
          {booking.timeline.map((event) => (
            <Row key={event.at + event.type} label={formatDateTime(event.at)}>
              <span className="font-medium">{EVENTS[event.type] ?? event.type}</span>
              {event.note ? (
                <span className="block text-muted-foreground">{event.note}</span>
              ) : null}
            </Row>
          ))}
        </Card>
      </div>
    </>
  );
}
