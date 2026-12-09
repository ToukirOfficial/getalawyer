"use client";

import { use, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import {
  DISPUTE_STATUS_LABELS,
  DISPUTE_STATUSES,
  type DisputeDetailDto,
  type DisputeStatus,
} from "@gal/shared";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { useFormAction } from "@/lib/use-form";
import { Facts } from "@/components/action-dialog";
import { DisputeTimers } from "@/components/dispute-timer";
import { FormError, SelectField, TextAreaField } from "@/components/form";
import { ErrorState, LoadingBlock } from "@/components/states";
import { Button, buttonVariants } from "@/components/ui/button";

const panel = "overflow-hidden rounded-xl border bg-card";
const panelTitle = "border-b bg-muted/50 px-4 py-2.5 font-sans text-sm font-semibold";

export default function DisputePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const state = useApi<DisputeDetailDto>(`/admin/disputes/${id}`);
  const [now] = useState(() => Date.now());
  const [status, setStatus] = useState<DisputeStatus>();
  const [noteKey, setNoteKey] = useState(0);
  const note = useFormAction();
  const change = useFormAction();
  if (state.error) return <ErrorState error={state.error} onRetry={state.reload} />;
  if (!state.data) return <LoadingBlock rows={6} />;
  const dispute = state.data;
  const chosen = status ?? dispute.status;

  async function addNote(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = String(new FormData(event.currentTarget).get("body") ?? "");
    const ok = await note.run(() =>
      api(`/admin/disputes/${id}/notes`, { method: "POST", json: { body } }),
    );
    if (!ok) return;
    setNoteKey((key) => key + 1);
    state.reload();
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const resolution = String(new FormData(event.currentTarget).get("resolution") ?? "").trim();
    const ok = await change.run(() =>
      api(`/admin/disputes/${id}`, {
        method: "PATCH",
        json: { status: chosen, ...(resolution ? { resolution } : {}) },
      }),
    );
    if (!ok) return;
    toast.success("Dispute updated.");
    setStatus(undefined);
    state.reload();
  }

  return (
    <>
      <Link
        href="/admin/disputes"
        className={buttonVariants({ variant: "ghost", className: "mb-3 -ml-2.5 h-11 px-2.5" })}
      >
        <ArrowLeft aria-hidden /> Disputes
      </Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3 border-b pb-5">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">
            {dispute.booking.clientName} and {dispute.firm.name}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {DISPUTE_STATUS_LABELS[dispute.status]}, opened {formatDateTime(dispute.createdAt)} by{" "}
            {dispute.openedBy === "client" ? "the client" : "the team"}
          </p>
        </div>
        <DisputeTimers dispute={dispute} now={now} />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
        <div className="grid gap-4">
          <section className={panel}>
            <h2 className={panelTitle}>The problem</h2>
            <p className="px-4 py-3.5 text-sm whitespace-pre-line">{dispute.message}</p>
            {dispute.resolution ? (
              <div className="border-t px-4 py-3.5 text-sm">
                <p className="font-medium">How it was resolved</p>
                <p className="mt-1 whitespace-pre-line text-muted-foreground">
                  {dispute.resolution}
                </p>
              </div>
            ) : null}
          </section>

          <section className={panel}>
            <h2 className={panelTitle}>Notes</h2>
            {dispute.notes.length === 0 ? (
              <p className="px-4 py-3.5 text-sm text-muted-foreground">
                No notes yet. The first note counts as the answer the 24-hour timer waits for.
              </p>
            ) : (
              <ul className="divide-y text-sm">
                {dispute.notes.map((one) => (
                  <li key={one.id} className="grid gap-1 px-4 py-3">
                    <span className="text-muted-foreground">
                      {one.author}, {formatDateTime(one.at)}
                    </span>
                    <span className="whitespace-pre-line">{one.body}</span>
                  </li>
                ))}
              </ul>
            )}
            <form key={noteKey} onSubmit={addNote} className="grid gap-3 border-t p-4" noValidate>
              <TextAreaField
                label="Add a note"
                name="body"
                required
                maxLength={2000}
                className="min-h-20"
                hint="Who you spoke to and what was said. Only the team sees notes."
                error={note.fields.body}
              />
              <FormError message={note.fields.body ? undefined : note.error} />
              <Button type="submit" className="h-11 w-fit" disabled={note.busy}>
                {note.busy ? "Saving…" : "Add note"}
              </Button>
            </form>
          </section>
        </div>

        <div className="grid gap-4">
          <section className={panel}>
            <h2 className={panelTitle}>Booking</h2>
            <div className="grid gap-4 p-4">
              <Facts
                items={[
                  ["Reference", dispute.booking.reference],
                  ["Service", dispute.booking.serviceName],
                  ["Client", dispute.booking.clientName],
                  ["Email", dispute.client.email],
                  ["Phone", dispute.client.phone],
                  ["Firm", dispute.firm.name],
                ]}
              />
              <Link
                href={`/admin/bookings/${dispute.booking.id}`}
                className={buttonVariants({ variant: "outline", className: "h-11 w-fit" })}
              >
                Open the booking
              </Link>
            </div>
          </section>

          <section className={panel}>
            <h2 className={panelTitle}>Status</h2>
            <form onSubmit={save} className="grid gap-4 p-4" noValidate>
              <SelectField
                label="Status"
                value={chosen}
                onChange={(e) => setStatus(e.target.value as DisputeStatus)}
              >
                {DISPUTE_STATUSES.map((one) => (
                  <option key={one} value={one}>
                    {DISPUTE_STATUS_LABELS[one]}
                  </option>
                ))}
              </SelectField>
              {chosen === "resolved" ? (
                <TextAreaField
                  label="How was it resolved?"
                  name="resolution"
                  required
                  maxLength={2000}
                  className="min-h-20"
                  defaultValue={dispute.resolution ?? ""}
                  error={change.fields.resolution}
                />
              ) : null}
              <FormError message={change.fields.resolution ? undefined : change.error} />
              <Button
                type="submit"
                className="h-11 w-fit"
                disabled={change.busy || (chosen === dispute.status && chosen !== "resolved")}
              >
                {change.busy ? "Saving…" : "Save status"}
              </Button>
            </form>
          </section>
        </div>
      </div>
    </>
  );
}
