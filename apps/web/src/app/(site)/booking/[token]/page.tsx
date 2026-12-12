import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarPlus, CircleCheck, MapPin, Phone, Video } from "lucide-react";
import {
  BOOKING_STATUS_LABELS,
  type ClientBookingDto,
  FEE_DISCLOSURE,
  SERVICE_MODE_LABELS,
} from "@gal/shared";
import { formatLongDay, formatPounds, formatTime } from "@/lib/format";
import { publicApi } from "@/lib/server-api";
import { BookingActions } from "@/components/booking-actions";
import { Stars } from "@/components/booking-detail";
import { buttonVariants } from "@/components/ui/button";

type Props = { params: Promise<{ token: string }> };

// The address holds the client's secret link: keep it out of search engines and referrers.
export const metadata: Metadata = {
  title: "Your booking",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const MODE_ICONS = { video: Video, phone: Phone, in_person: MapPin } as const;

export default async function BookingPage({ params }: Props) {
  const { token } = await params;
  const booking = /^[\w-]{20,200}$/.test(token)
    ? await publicApi<ClientBookingDto>(`/bookings/${token}`)
    : null;
  if (!booking) notFound();

  const confirmed = booking.status === "confirmed";
  const minutes = Math.round(
    (new Date(booking.endsAt).getTime() - new Date(booking.startsAt).getTime()) / 60_000,
  );
  const ModeIcon = MODE_ICONS[booking.mode];
  const how =
    booking.mode === "video"
      ? "On this page: the call room opens 10 minutes before your appointment."
      : booking.mode === "phone"
        ? `${booking.lawyerName} will call you on ${booking.clientPhone}.`
        : (booking.officeAddress ?? "At the firm's office.");
  const refunded =
    booking.refundedPence > 0 ? ` ${formatPounds(booking.refundedPence)} refunded.` : "";
  // PRD 10: always say plainly whether the card was charged.
  const money =
    booking.priceType === "free"
      ? "Free. Your card is not charged."
      : booking.paidPence === 0
        ? `${formatPounds(booking.pricePence)}. Your card has not been charged.`
        : booking.priceType === "deposit"
          ? `${formatPounds(booking.paidPence)} deposit charged to your card.${refunded}${confirmed ? ` ${formatPounds(booking.remainingPence)} is still to pay, to the firm directly.` : ""}`
          : `${formatPounds(booking.paidPence)} charged to your card.${refunded}`;
  const cancelled = booking.status === "cancelled";
  const title = confirmed
    ? "You are booked"
    : booking.movedToToken
      ? "This appointment was moved"
      : cancelled
        ? "This appointment is cancelled"
        : booking.status === "completed"
          ? "Your appointment has taken place"
          : `Booking: ${BOOKING_STATUS_LABELS[booking.status].toLowerCase()}`;
  const lead = confirmed
    ? `We have sent the details to ${booking.clientEmail} and a text to ${booking.clientPhone}.`
    : booking.movedToToken
      ? "You moved it to a new time. This page shows the old one."
      : cancelled
        ? `${booking.cancelledBy === "firm" ? `${booking.firm.name} cancelled it.` : "You cancelled it."} ${
            booking.refundedPence > 0
              ? `${formatPounds(booking.refundedPence)} is on its way back to your card, usually within 5 to 10 working days.`
              : booking.paidPence > 0
                ? "It was after the free cancellation time, so the payment is not refunded."
                : "Nothing was paid."
          }`
        : `Reference ${booking.reference}.`;

  return (
    <div className="mx-auto grid max-w-2xl gap-6 py-8 sm:py-12">
      <header className="grid gap-3">
        {confirmed ? <CircleCheck className="size-10 text-ok" aria-hidden /> : null}
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="text-muted-foreground">{lead}</p>
        {booking.movedToToken ? (
          <Link
            href={`/booking/${booking.movedToToken}`}
            className={buttonVariants({ size: "touch", className: "w-fit" })}
          >
            Open your new booking
          </Link>
        ) : cancelled ? (
          <Link
            href={`/firms/${booking.firm.slug}`}
            className={buttonVariants({ size: "touch", className: "w-fit" })}
          >
            Book another time
          </Link>
        ) : null}
      </header>

      <section aria-label="Appointment" className="overflow-hidden rounded-2xl border bg-card">
        <div
          className={
            confirmed || booking.status === "completed"
              ? "grid gap-1 bg-primary p-5 text-primary-foreground"
              : "grid gap-1 bg-muted p-5"
          }
        >
          <p className="font-heading text-2xl font-semibold">{formatLongDay(booking.startsAt)}</p>
          <p className="text-lg">
            {formatTime(booking.startsAt)} to {formatTime(booking.endsAt)}{" "}
            <span className="opacity-80">UK time, {minutes} minutes</span>
          </p>
        </div>
        <dl className="divide-y text-sm">
          <div className="flex gap-4 px-5 py-3.5">
            <dt className="w-24 shrink-0 text-muted-foreground">What</dt>
            <dd className="font-medium">{booking.serviceName}</dd>
          </div>
          <div className="flex gap-4 px-5 py-3.5">
            <dt className="w-24 shrink-0 text-muted-foreground">With</dt>
            <dd>
              <span className="font-medium">{booking.lawyerName}</span>,{" "}
              <Link href={`/firms/${booking.firm.slug}`} className="underline underline-offset-4">
                {booking.firm.name}
              </Link>
            </dd>
          </div>
          <div className="flex gap-4 px-5 py-3.5">
            <dt className="w-24 shrink-0 text-muted-foreground">How</dt>
            <dd className="grid gap-1">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <ModeIcon className="size-4 text-primary" aria-hidden />
                {SERVICE_MODE_LABELS[booking.mode]}
              </span>
              <span className="text-muted-foreground">{how}</span>
              {booking.mapUrl ? (
                <a
                  href={booking.mapUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 w-fit items-center underline underline-offset-4"
                >
                  Open in maps
                </a>
              ) : null}
            </dd>
          </div>
          <div className="flex gap-4 px-5 py-3.5">
            <dt className="w-24 shrink-0 text-muted-foreground">Price</dt>
            <dd>{money}</dd>
          </div>
          <div className="flex gap-4 px-5 py-3.5">
            <dt className="w-24 shrink-0 text-muted-foreground">Reference</dt>
            <dd className="font-medium tabular-nums">{booking.reference}</dd>
          </div>
        </dl>
      </section>

      {booking.callOpensAt ? (
        <section aria-label="Video call" className="grid gap-3 rounded-2xl border p-5">
          <h2 className="font-sans text-base font-semibold">Your video call</h2>
          <p className="text-sm text-muted-foreground">
            The room opens at {formatTime(booking.callOpensAt)}, 10 minutes before the start. Use
            the latest Safari on an iPhone or Chrome on Android or a computer.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href={`/booking/${token}/call`} className={buttonVariants({ size: "touch" })}>
              <Video aria-hidden /> Go to the call room
            </Link>
            <Link
              href="/device-check"
              className={buttonVariants({ variant: "outline", size: "touch" })}
            >
              Test camera and microphone
            </Link>
          </div>
        </section>
      ) : null}

      {confirmed ? (
        <div className="flex flex-wrap gap-3">
          <a
            href={`/api/public/bookings/${token}/calendar`}
            className={buttonVariants({
              size: "touch",
              variant: booking.callOpensAt ? "outline" : "default",
            })}
          >
            <CalendarPlus aria-hidden /> Add to calendar
          </a>
          <a
            href={`tel:${booking.firm.phone.replaceAll(" ", "")}`}
            className={buttonVariants({ variant: "outline", size: "touch" })}
          >
            <Phone aria-hidden /> Call the firm
          </a>
        </div>
      ) : null}

      {booking.review ? (
        <section aria-label="Your review" className="grid gap-2 rounded-2xl border p-5 text-sm">
          <h2 className="font-sans text-base font-semibold">Your review</h2>
          <Stars rating={booking.review.rating} />
          {booking.review.comment ? (
            <p className="whitespace-pre-line">{booking.review.comment}</p>
          ) : null}
        </section>
      ) : null}

      <BookingActions token={token} booking={booking} />

      {confirmed ? (
        <p className="text-sm text-muted-foreground">
          Keep the link in your email: it opens this page again.
        </p>
      ) : null}
      <p className="border-t pt-4 text-sm text-muted-foreground">
        Get A Lawyer is a marketplace, not a law firm. Your advice comes from {booking.firm.name},
        and your contract is with them. {FEE_DISCLOSURE}
      </p>
    </div>
  );
}
