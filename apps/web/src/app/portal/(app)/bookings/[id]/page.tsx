"use client";

import { use, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CircleCheck, UserCheck, UserX, Video, X } from "lucide-react";
import { type BookingDetailDto, FEE_APPEAL_DAYS, FIRM_MANAGERS } from "@gal/shared";
import { api } from "@/lib/api";
import { formatPounds } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { type AdminAction, ActionDialog } from "@/components/action-dialog";
import { useMe } from "@/components/app-shell";
import { BookingCards } from "@/components/booking-detail";
import { ErrorState, LoadingBlock } from "@/components/states";
import { BookingStatusBadge } from "@/components/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";

export default function BookingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const state = useApi<BookingDetailDto>(`/portal/bookings/${id}`);
  const [action, setAction] = useState<AdminAction>();
  const me = useMe();
  if (state.error) return <ErrorState error={state.error} onRetry={state.reload} />;
  if (!state.data) return <LoadingBlock rows={6} />;
  const booking = state.data;
  const post = (path: string, json: unknown) =>
    api(`/portal/bookings/${id}/${path}`, { method: "POST", json });
  const paid = booking.payment ? booking.payment.amountPence - booking.payment.refundedPence : 0;

  const cancel: AdminAction = {
    title: "Cancel this booking?",
    description:
      paid > 0
        ? `${booking.clientName} is refunded in full straight away and gets an email with a link to book again. You pay no fee.`
        : `${booking.clientName} gets an email with a link to book again.`,
    confirmLabel: "Cancel booking",
    destructive: true,
    reason: true,
    reasonHint: "The client reads this in their email.",
    done: "Booking cancelled.",
    run: ({ reason }) => post("cancel", { reason }),
  };
  const attended: AdminAction = {
    title: "The client attended?",
    description: "The booking is marked completed. This cannot be changed afterwards.",
    confirmLabel: "Mark attended",
    done: "Marked attended.",
    run: () => post("outcome", { outcome: "attended" }),
  };
  const noShow: AdminAction = {
    title: "The client did not come?",
    description:
      paid > 0
        ? "The booking is marked as a no-show. You keep the payment. This cannot be changed afterwards."
        : "The booking is marked as a no-show, with no fee. This cannot be changed afterwards.",
    confirmLabel: "Mark no-show",
    destructive: true,
    done: "Marked as a no-show.",
    run: () => post("outcome", { outcome: "client_no_show" }),
  };

  const appeal: AdminAction = {
    title: "Already your client?",
    description: `If this person was your client before they booked here, tell us how you know. We check and answer by email. If we agree, the new-client fee of ${formatPounds(booking.feePence)} is dropped.`,
    confirmLabel: "Send to Get A Lawyer",
    reason: true,
    reasonLabel: "How do you know this client?",
    reasonHint: "For example an earlier matter, with its date. The Get A Lawyer team reads this.",
    done: "Sent. We will email you the answer.",
    run: ({ reason }) => post("appeal", { note: reason }),
  };
  const manages = (FIRM_MANAGERS as readonly string[]).includes(me.role);

  return (
    <>
      <Link
        href="/portal/bookings"
        className={buttonVariants({ variant: "ghost", className: "mb-3 -ml-2.5 h-11 px-2.5" })}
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

      {booking.mode === "video" && ["confirmed", "in_progress"].includes(booking.status) ? (
        <section className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4">
          <div className="min-w-0">
            <h2 className="font-sans text-base font-semibold">Video call</h2>
            <p className="text-sm text-muted-foreground">
              {me.lawyer?.id === booking.lawyer.id
                ? "The room opens 10 minutes before the start. If you have not joined 10 minutes after it, the client is refunded in full."
                : `Only ${booking.lawyer.name} can enter the room. If they have not joined 10 minutes after the start, the client is refunded in full.`}
            </p>
          </div>
          {me.lawyer?.id === booking.lawyer.id ? (
            <Link
              href={`/portal/bookings/${id}/call`}
              className={buttonVariants({ className: "h-11" })}
            >
              <Video aria-hidden /> Go to the call room
            </Link>
          ) : null}
        </section>
      ) : null}
      {booking.canMarkOutcome ? (
        <section className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4">
          <div className="min-w-0">
            <h2 className="font-sans text-base font-semibold">What happened?</h2>
            <p className="text-sm text-muted-foreground">
              Say whether the client came. If you say nothing for 48 hours it counts as attended.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button className="h-11" onClick={() => setAction(attended)}>
              <CircleCheck aria-hidden /> Client attended
            </Button>
            <Button variant="outline" className="h-11" onClick={() => setAction(noShow)}>
              <UserX aria-hidden /> Client did not come
            </Button>
          </div>
        </section>
      ) : null}
      {booking.disputeOpen ? (
        <p className="mb-4 rounded-xl border border-warn/40 bg-warn-soft px-4 py-3 text-sm text-warn">
          A problem with this booking is with the Get A Lawyer team. They will be in touch with you.
        </p>
      ) : null}

      <BookingCards booking={booking} />

      {booking.canAppeal && manages ? (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t pt-5">
          <p className="max-w-prose text-sm text-muted-foreground">
            Was this person your client before they booked here? Tell us within {FEE_APPEAL_DAYS}{" "}
            days of the booking and we will look at the new-client fee.
          </p>
          <Button variant="outline" className="h-11" onClick={() => setAction(appeal)}>
            <UserCheck aria-hidden /> Already my client
          </Button>
        </div>
      ) : null}

      {booking.canCancel ? (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t pt-5">
          <p className="max-w-prose text-sm text-muted-foreground">
            {booking.canMarkOutcome
              ? "Did it not go ahead on your side? Cancelling refunds the client in full."
              : "Cannot make it? Cancelling refunds the client in full, whenever you do it."}
          </p>
          <Button variant="outline" className="h-11" onClick={() => setAction(cancel)}>
            <X aria-hidden /> Cancel booking
          </Button>
        </div>
      ) : null}

      <ActionDialog action={action} onClose={() => setAction(undefined)} onDone={state.reload} />
    </>
  );
}
