"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, X } from "lucide-react";
import {
  APPEAL_STATUS_LABELS,
  APPEAL_STATUSES,
  type AppealRowDto,
  type AppealStatus,
  BOOKING_SOURCE_LABELS,
  BOOKING_STATUS_LABELS,
} from "@gal/shared";
import { api } from "@/lib/api";
import { formatDate, formatDateTime, formatPounds } from "@/lib/format";
import { type AdminAction, ActionDialog } from "@/components/action-dialog";
import { AdminList } from "@/components/admin-list";
import { useMe } from "@/components/app-shell";
import { Pill } from "@/components/status-badge";
import { Button } from "@/components/ui/button";

const TONE: Record<AppealStatus, "good" | "waiting" | "bad"> = {
  pending: "waiting",
  accepted: "good",
  rejected: "bad",
};

/** A-09: "Already my client" appeals, with what we know about the client at that firm. */
export default function AppealsPage() {
  const me = useMe();
  const [action, setAction] = useState<AdminAction>();
  const [reload, setReload] = useState<() => void>(() => () => undefined);
  const canDecide = me.role === "platform_admin";

  const decide = (appeal: AppealRowDto, accept: boolean, refresh: () => void) => {
    setReload(() => refresh);
    setAction({
      title: accept ? "Accept this appeal?" : "Reject this appeal?",
      description: accept
        ? `The new-client fee of ${formatPounds(appeal.booking.feePence)} on ${appeal.booking.reference} is dropped. Any part already taken from the client's payment goes back to ${appeal.firm.name}, and any part on an invoice is credited. This cannot be undone.`
        : `The fee of ${formatPounds(appeal.booking.feePence)} on ${appeal.booking.reference} stays. ${appeal.firm.name} cannot ask again for this booking.`,
      confirmLabel: accept ? "Accept and drop the fee" : "Reject",
      destructive: !accept,
      reason: true,
      done: accept ? "Appeal accepted. The fee is dropped." : "Appeal rejected.",
      run: ({ reason }) =>
        api(`/admin/appeals/${appeal.id}/decision`, { method: "POST", json: { accept, reason } }),
    });
  };

  return (
    <>
      <AdminList<AppealRowDto>
        title="Fee appeals"
        intro="A firm says a marketplace booking came from someone who was already its client. Check the earlier bookings, then accept or reject with a reason."
        path="/admin/appeals"
        searchLabel="Search by firm or reference"
        statuses={APPEAL_STATUSES}
        statusLabels={APPEAL_STATUS_LABELS}
        row={(appeal, refresh) => (
          <li key={appeal.id} className="grid gap-3 px-4 py-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <p className="min-w-0 flex-1 basis-64 font-medium">
                {appeal.firm.name}
                <span className="block text-sm font-normal text-muted-foreground">
                  Asked on {formatDateTime(appeal.at)}
                </span>
              </p>
              <span className="font-medium tabular-nums">
                {formatPounds(appeal.booking.feePence)} fee
              </span>
              <Pill label={APPEAL_STATUS_LABELS[appeal.status]} tone={TONE[appeal.status]} />
            </div>
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Booking</dt>
                <dd>
                  <Link
                    href={`/admin/bookings/${appeal.booking.id}`}
                    className="font-medium tabular-nums underline underline-offset-4"
                  >
                    {appeal.booking.reference}
                  </Link>
                  , {appeal.booking.serviceName}, {formatDate(appeal.booking.startsAt)},{" "}
                  {BOOKING_STATUS_LABELS[appeal.booking.status].toLowerCase()}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Came from</dt>
                <dd>
                  {BOOKING_SOURCE_LABELS[appeal.booking.source]}, booked on{" "}
                  {formatDate(appeal.booking.bookedAt)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Client</dt>
                <dd className="break-words">
                  {appeal.booking.clientName}, {appeal.booking.clientEmail},{" "}
                  {appeal.booking.clientPhone}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">The firm says</dt>
                <dd className="whitespace-pre-line">{appeal.note}</dd>
              </div>
            </dl>
            <div className="rounded-lg border bg-muted/40 px-3 py-2.5 text-sm">
              <p className="font-medium">
                {appeal.matches.length === 0
                  ? "No other booking at this firm with the same email or phone."
                  : `${appeal.matches.length} other ${appeal.matches.length === 1 ? "booking" : "bookings"} at this firm with the same email or phone`}
              </p>
              {appeal.matches.length > 0 ? (
                <ul className="mt-1.5 grid gap-1 text-muted-foreground">
                  {appeal.matches.map((match) => (
                    <li key={match.reference}>
                      <span className="tabular-nums text-foreground">{match.reference}</span>,{" "}
                      {formatDate(match.startsAt)},{" "}
                      {BOOKING_STATUS_LABELS[match.status].toLowerCase()},{" "}
                      {BOOKING_SOURCE_LABELS[match.source].toLowerCase()}. Same{" "}
                      {[match.sameEmail ? "email" : null, match.samePhone ? "phone" : null]
                        .filter(Boolean)
                        .join(" and ")}
                      .
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            {appeal.reason ? (
              <p className="text-sm">
                <span className="text-muted-foreground">
                  Our answer{appeal.decidedAt ? ` on ${formatDate(appeal.decidedAt)}` : ""}:
                </span>{" "}
                {appeal.reason}
              </p>
            ) : null}
            {appeal.status === "pending" && canDecide ? (
              <div className="flex flex-wrap gap-2">
                <Button className="h-10" onClick={() => decide(appeal, true, refresh)}>
                  <Check aria-hidden /> Accept
                </Button>
                <Button
                  variant="outline"
                  className="h-10"
                  onClick={() => decide(appeal, false, refresh)}
                >
                  <X aria-hidden /> Reject
                </Button>
              </div>
            ) : null}
          </li>
        )}
      />
      <ActionDialog action={action} onClose={() => setAction(undefined)} onDone={reload} />
    </>
  );
}
