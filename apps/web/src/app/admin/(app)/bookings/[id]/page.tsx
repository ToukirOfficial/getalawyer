"use client";

import { use, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Banknote, LifeBuoy } from "lucide-react";
import { toast } from "sonner";
import {
  type AdminBookingDetailDto,
  DISPUTE_STATUS_LABELS,
  type DisputeDetailDto,
} from "@gal/shared";
import { api } from "@/lib/api";
import { formatDateTime, formatPounds, toPence } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { useFormAction } from "@/lib/use-form";
import { useMe } from "@/components/app-shell";
import { BookingCards } from "@/components/booking-detail";
import { FormError, TextAreaField, TextField } from "@/components/form";
import { ErrorState, LoadingBlock } from "@/components/states";
import { BookingStatusBadge } from "@/components/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Open = "refund" | "dispute" | undefined;

export default function AdminBookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const me = useMe();
  const router = useRouter();
  const state = useApi<AdminBookingDetailDto>(`/admin/bookings/${id}`);
  const [open, setOpen] = useState<Open>();
  const form = useFormAction();
  if (state.error) return <ErrorState error={state.error} onRetry={state.reload} />;
  if (!state.data) return <LoadingBlock rows={6} />;
  const booking = state.data;
  const close = () => {
    setOpen(undefined);
    form.setError(undefined);
  };
  const live = ["requested", "confirmed", "in_progress"].includes(booking.status);
  const canRefund = me.role === "platform_admin" && booking.refundablePence > 0 && !live;
  const openDispute = booking.disputes.find((dispute) => dispute.status !== "resolved");

  async function refund(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const typed = String(data.get("amount") ?? "").trim();
    const amountPence = typed ? toPence(typed) : undefined;
    if (amountPence === null) {
      form.setError("Type the amount in pounds, like 30 or 30.50.");
      return;
    }
    const ok = await form.run(() =>
      api(`/admin/bookings/${id}/refund`, {
        method: "POST",
        json: { reason: String(data.get("reason") ?? ""), ...(amountPence ? { amountPence } : {}) },
      }),
    );
    if (!ok) return;
    toast.success("Refund made.");
    close();
    state.reload();
  }

  async function dispute(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = String(new FormData(event.currentTarget).get("message") ?? "");
    let made: DisputeDetailDto | undefined;
    const ok = await form.run(async () => {
      made = await api<DisputeDetailDto>("/admin/disputes", {
        method: "POST",
        json: { bookingId: id, message },
      });
    });
    if (ok && made) router.push(`/admin/disputes/${made.id}`);
  }

  return (
    <>
      <Link
        href="/admin/bookings"
        className={buttonVariants({ variant: "ghost", className: "mb-3 -ml-2.5 h-10 px-2.5" })}
      >
        <ArrowLeft aria-hidden /> Bookings
      </Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3 border-b pb-5">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{booking.clientName}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {booking.serviceName} at{" "}
            <Link href={`/admin/firms/${booking.firm.id}`} className="underline underline-offset-4">
              {booking.firm.name}
            </Link>
            , reference <span className="tabular-nums">{booking.reference}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <BookingStatusBadge status={booking.status} />
          {canRefund ? (
            <Button className="h-10" onClick={() => setOpen("refund")}>
              <Banknote aria-hidden /> Refund
            </Button>
          ) : null}
          {openDispute ? null : (
            <Button variant="outline" className="h-10" onClick={() => setOpen("dispute")}>
              <LifeBuoy aria-hidden /> Open a dispute
            </Button>
          )}
        </div>
      </div>

      {booking.disputes.length > 0 ? (
        <section className="mb-4 overflow-hidden rounded-xl border bg-card">
          <h2 className="border-b bg-muted/50 px-4 py-2.5 font-sans text-sm font-semibold">
            Disputes
          </h2>
          <ul className="divide-y text-sm">
            {booking.disputes.map((one) => (
              <li key={one.id}>
                <Link
                  href={`/admin/disputes/${one.id}`}
                  className="flex min-h-12 items-center justify-between gap-3 px-4 py-2.5 hover:bg-muted/60"
                >
                  <span>Opened {formatDateTime(one.createdAt)}</span>
                  <span className="font-medium">{DISPUTE_STATUS_LABELS[one.status]}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <BookingCards booking={booking} />

      <Dialog open={open === "refund"} onOpenChange={(next) => (next ? null : close())}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Refund {booking.clientName}</DialogTitle>
            <DialogDescription>
              Up to {formatPounds(booking.refundablePence)} can go back. The money comes out of the
              firm&apos;s payout and our fee is returned in the same share. Check the playbook
              first.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={refund} className="grid gap-4" noValidate>
            <TextField
              label="Amount in pounds"
              name="amount"
              inputMode="decimal"
              placeholder={(booking.refundablePence / 100).toFixed(2)}
              hint="Leave empty to refund everything that is left."
              error={form.fields.amountPence}
            />
            <TextAreaField
              label="Reason"
              name="reason"
              required
              maxLength={1000}
              hint="Kept on the booking and in the audit log. The firm sees it."
              error={form.fields.reason}
            />
            <FormError message={Object.keys(form.fields).length ? undefined : form.error} />
            <DialogFooter>
              <Button type="button" variant="outline" className="h-11" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" className="h-11" disabled={form.busy}>
                {form.busy ? "Refunding…" : "Refund"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={open === "dispute"} onOpenChange={(next) => (next ? null : close())}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Open a dispute</DialogTitle>
            <DialogDescription>
              For a problem that reached you another way, such as a phone call or an email.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={dispute} className="grid gap-4" noValidate>
            <TextAreaField
              label="What is the problem?"
              name="message"
              required
              maxLength={2000}
              error={form.fields.message}
            />
            <FormError message={form.fields.message ? undefined : form.error} />
            <DialogFooter>
              <Button type="button" variant="outline" className="h-11" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" className="h-11" disabled={form.busy}>
                {form.busy ? "Opening…" : "Open dispute"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
