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
      ? "The link to join appears on this page before your appointment. We also send it by email."
      : booking.mode === "phone"
        ? `${booking.lawyerName} will call you on ${booking.clientPhone}.`
        : (booking.officeAddress ?? "At the firm's office.");
  const money =
    booking.priceType === "free"
      ? "Free. Nothing to pay."
      : booking.priceType === "deposit"
        ? `${formatPounds(booking.paidPence)} deposit paid. ${formatPounds(booking.remainingPence)} is still to pay, to the firm directly.`
        : `${formatPounds(booking.paidPence)} paid.`;

  return (
    <div className="mx-auto grid max-w-2xl gap-6 py-8 sm:py-12">
      <header className="grid gap-3">
        {confirmed ? <CircleCheck className="size-10 text-ok" aria-hidden /> : null}
        <h1 className="text-3xl font-bold tracking-tight">
          {confirmed
            ? "You are booked"
            : `Booking: ${BOOKING_STATUS_LABELS[booking.status].toLowerCase()}`}
        </h1>
        <p className="text-muted-foreground">
          {confirmed
            ? `We have sent the details to ${booking.clientEmail} and a text to ${booking.clientPhone}.`
            : `Reference ${booking.reference}.`}
        </p>
      </header>

      <section aria-label="Appointment" className="overflow-hidden rounded-2xl border bg-card">
        <div className="grid gap-1 bg-primary p-5 text-primary-foreground">
          <p className="font-heading text-2xl font-semibold">{formatLongDay(booking.startsAt)}</p>
          <p className="text-lg">
            {formatTime(booking.startsAt)} to {formatTime(booking.endsAt)}{" "}
            <span className="text-primary-foreground/80">UK time, {minutes} minutes</span>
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
                  className="w-fit underline underline-offset-4"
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

      <div className="flex flex-wrap gap-3">
        <a
          href={`/api/public/bookings/${token}/calendar`}
          className={buttonVariants({ size: "touch" })}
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

      <p className="text-sm text-muted-foreground">
        Keep the link in your email: it opens this page again. Need to change something? Call{" "}
        {booking.firm.name} on {booking.firm.phone}.
      </p>
      <p className="border-t pt-4 text-sm text-muted-foreground">
        Get A Lawyer is a marketplace, not a law firm. Your advice comes from {booking.firm.name},
        and your contract is with them. {FEE_DISCLOSURE}
      </p>
    </div>
  );
}
