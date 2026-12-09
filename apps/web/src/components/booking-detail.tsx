import { Mail, Phone, Star } from "lucide-react";
import {
  APPEAL_STATUS_LABELS,
  BOOKING_SOURCE_LABELS,
  type BookingDetailDto,
  FEE_TYPE_LABELS,
  SERVICE_MODE_LABELS,
} from "@gal/shared";
import { formatDateTime, formatLongDay, formatPounds, formatTime } from "@/lib/format";
import { MODE_ICONS } from "./booking-rows";
import { Pill } from "./status-badge";

export function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border bg-card">
      <h2 className="border-b bg-muted/50 px-4 py-2.5 font-sans text-sm font-semibold">{title}</h2>
      <dl className="divide-y text-sm">{children}</dl>
    </section>
  );
}

export function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-4 px-4 py-3">
      <dt className="w-28 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1 break-words">{children}</dd>
    </div>
  );
}

const EVENTS: Record<string, string> = {
  booked: "Booked",
  requested: "Asked to talk now",
  accepted: "Lawyer accepted",
  declined: "Lawyer declined",
  expired: "Not answered in time",
  paid: "Card charged",
  payment_failed: "Payment needs attention",
  hold_release_failed: "Card hold needs attention",
  cancelled: "Cancelled",
  rescheduled: "Moved to a new time",
  completed: "Attended",
  joined: "Joined the call",
  left: "Left the call",
  call_started: "Call started",
  firm_no_show: "Lawyer did not join",
  client_no_show: "Client did not come",
  reminder: "Reminder sent",
  reviewed: "Review left",
  reported: "Problem reported",
  refunded: "Refund",
  refund_failed: "Refund needs attention",
  dispute_resolved: "Dispute resolved",
  fee_appeal: "Fee appeal sent",
  fee_appeal_accepted: "Fee appeal accepted",
  fee_appeal_rejected: "Fee appeal not accepted",
  fee_return_failed: "Fee return needs attention",
};

const FEE_STATUS = {
  pending: "Only charged if the appointment goes ahead.",
  earned: "Charged: the appointment went ahead.",
  void: "Not charged.",
} as const;

/** How the fee reaches us, in the firm's words. */
function feeNote(booking: BookingDetailDto): string {
  if (booking.appeal?.status === "accepted") {
    return "Dropped: we agreed this person was already your client.";
  }
  if (booking.feeType === "none") {
    return booking.source === "firm_link"
      ? "Free bookings through your own link carry no fee."
      : "This client has booked your firm before, so there is no fee.";
  }
  if (booking.feeStatus === "void") return FEE_STATUS.void;
  const parts = [
    booking.applicationFeePence > 0
      ? `${formatPounds(booking.applicationFeePence)} taken from the client's payment`
      : null,
    booking.invoiceFeePence > 0
      ? `${formatPounds(booking.invoiceFeePence)} on your monthly invoice`
      : null,
  ].filter(Boolean);
  const back = booking.payment?.feeReversedPence ?? 0;
  return `${parts.join(", ")}${back > 0 ? `, ${formatPounds(back)} of it given back with the refund` : ""}. ${FEE_STATUS[booking.feeStatus]}`;
}

export function Stars({ rating }: { rating: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={`${rating} out of 5`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          aria-hidden
          className={
            star <= rating ? "size-4 fill-warn text-warn" : "size-4 text-muted-foreground/40"
          }
        />
      ))}
    </span>
  );
}

/** Everything about one booking, the same for the firm and for the platform team. */
export function BookingCards({ booking }: { booking: BookingDetailDto }) {
  const Icon = MODE_ICONS[booking.mode];
  return (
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
        {booking.cancelledBy ? (
          <Row label="Cancelled by">
            {{ client: "The client", firm: "The firm", admin: "Get A Lawyer" }[
              booking.cancelledBy
            ] ?? booking.cancelledBy}
            {booking.cancelReason ? (
              <span className="block text-muted-foreground">{booking.cancelReason}</span>
            ) : null}
          </Row>
        ) : null}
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
            className="inline-flex min-h-11 items-center gap-1.5 underline underline-offset-4"
          >
            <Phone className="size-3.5" aria-hidden />
            {booking.clientPhone}
          </a>
        </Row>
        <Row label="Email">
          <a
            href={`mailto:${booking.clientEmail}`}
            className="inline-flex min-h-11 items-center gap-1.5 underline underline-offset-4"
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
        {booking.review ? (
          <Row label="Review">
            <Stars rating={booking.review.rating} />
            {booking.review.comment ? (
              <span className="mt-1 block whitespace-pre-line">{booking.review.comment}</span>
            ) : null}
          </Row>
        ) : null}
      </Card>

      <Card title="Payment and fee">
        <Row label="Price">
          {booking.priceType === "free" ? "Free" : formatPounds(booking.pricePence)}
        </Row>
        {booking.priceType === "free" ? null : (
          <Row label="Client's card">
            {booking.payment ? (
              <>
                <span className="font-medium">
                  Charged {formatPounds(booking.payment.amountPence)}
                </span>
                {booking.priceType === "deposit" ? " as a deposit" : ""}
              </>
            ) : booking.type === "instant" &&
              (booking.status === "requested" ||
                booking.status === "confirmed" ||
                booking.status === "in_progress") ? (
              <span className="font-medium">Held. Charged only when the call starts.</span>
            ) : (
              <span className="font-medium">Not charged</span>
            )}
          </Row>
        )}
        {booking.refunds.map((refund) => (
          <Row key={refund.at} label="Refunded">
            <span className="font-medium">{formatPounds(refund.amountPence)}</span> on{" "}
            {formatDateTime(refund.at)}
            <span className="block text-muted-foreground">
              {refund.automatic ? "Automatic" : "By Get A Lawyer"}: {refund.reason}
            </span>
          </Row>
        ))}
        {booking.priceType === "deposit" ? (
          <Row label="Still to pay">
            {formatPounds(booking.pricePence - booking.chargedPence)}, to the firm directly
          </Row>
        ) : null}
        <Row label="Our fee">
          <span className="font-medium">
            {FEE_TYPE_LABELS[booking.feeType]}
            {booking.feePence > 0 ? `: ${formatPounds(booking.feePence)}` : ""}
          </span>
          <span className="block text-muted-foreground">{feeNote(booking)}</span>
        </Row>
        {booking.appeal ? (
          <Row label="Fee appeal">
            <span className="font-medium">{APPEAL_STATUS_LABELS[booking.appeal.status]}</span>,
            asked on {formatDateTime(booking.appeal.at)}
            <span className="block whitespace-pre-line text-muted-foreground">
              {booking.appeal.note}
            </span>
            {booking.appeal.reason ? (
              <span className="mt-1 block whitespace-pre-line">
                Our answer: {booking.appeal.reason}
              </span>
            ) : null}
          </Row>
        ) : null}
      </Card>

      <Card title="Timeline">
        {booking.timeline.map((event) => (
          <Row key={event.at + event.type} label={formatDateTime(event.at)}>
            <span className="font-medium">{EVENTS[event.type] ?? event.type}</span>
            {event.note ? <span className="block text-muted-foreground">{event.note}</span> : null}
          </Row>
        ))}
      </Card>
    </div>
  );
}
