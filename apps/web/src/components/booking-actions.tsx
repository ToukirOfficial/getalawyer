"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Flag, Star, X } from "lucide-react";
import { toast } from "sonner";
import type { BookingTokenDto, ClientBookingDto, SlotDto } from "@gal/shared";
import { api } from "@/lib/api";
import { formatDateTime, formatLongDay, formatPounds, formatTime } from "@/lib/format";
import { useFormAction } from "@/lib/use-form";
import { cn } from "@/lib/utils";
import { FormError, TextAreaField } from "./form";
import { SlotPicker } from "./slot-picker";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";

type Open = "cancel" | "move" | "report" | undefined;

/** C-22 to C-25: what the client can do from the link in their email. No login. */
export function BookingActions({ token, booking }: { token: string; booking: ClientBookingDto }) {
  const router = useRouter();
  const [open, setOpen] = useState<Open>();
  const [slot, setSlot] = useState<SlotDto>();
  const form = useFormAction();
  const base = `/public/bookings/${token}`;
  const close = () => {
    setOpen(undefined);
    setSlot(undefined);
    form.setError(undefined);
  };
  const dialog = (name: Open) => ({
    open: open === name,
    onOpenChange: (next: boolean) => (next ? setOpen(name) : close()),
  });

  async function cancel() {
    const ok = await form.run(() => api(`${base}/cancel`, { method: "POST" }));
    if (!ok) return;
    toast.success("Your appointment is cancelled.");
    close();
    router.refresh();
  }

  async function move() {
    if (!slot) return;
    let next: BookingTokenDto | undefined;
    const ok = await form.run(async () => {
      next = await api<BookingTokenDto>(`${base}/reschedule`, {
        method: "POST",
        json: { start: slot.start },
      });
    });
    if (!ok || !next) return;
    toast.success("Your appointment has moved.");
    router.replace(`/booking/${next.token}`);
  }

  async function report(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = String(new FormData(event.currentTarget).get("message") ?? "");
    const ok = await form.run(() => api(`${base}/report`, { method: "POST", json: { message } }));
    if (!ok) return;
    toast.success("Thank you. We have your report.");
    close();
    router.refresh();
  }

  const paid = booking.paidPence - booking.refundedPence;
  const refundLine =
    paid <= 0
      ? "Nothing was paid, so there is nothing to refund."
      : booking.cancelRefundPence > 0
        ? `You get ${formatPounds(booking.cancelRefundPence)} back on your card, usually within 5 to 10 working days.`
        : `It is past the free cancellation time (${formatDateTime(booking.freeUntil)}), so the ${formatPounds(paid)} you paid is not refunded.`;

  return (
    <>
      {booking.canCancel ? (
        <section aria-label="Change your booking" className="grid gap-3 rounded-2xl border p-5">
          <h2 className="font-sans text-base font-semibold">Need to change it?</h2>
          <p className="text-sm text-muted-foreground">
            {booking.canReschedule
              ? `Move or cancel for free until ${formatDateTime(booking.freeUntil)} UK time.${paid > 0 ? " After that, cancelling gives no refund." : ""}`
              : paid > 0
                ? `The free cancellation time ended on ${formatDateTime(booking.freeUntil)}. You can still cancel, but with no refund. To move the appointment, call the firm.`
                : "It is too late to move this online. You can still cancel, or call the firm."}
          </p>
          <div className="flex flex-wrap gap-3">
            {booking.canReschedule ? (
              <Button variant="outline" size="touch" onClick={() => setOpen("move")}>
                <CalendarClock aria-hidden /> Move to another time
              </Button>
            ) : null}
            <Button variant="outline" size="touch" onClick={() => setOpen("cancel")}>
              <X aria-hidden /> Cancel appointment
            </Button>
          </div>
        </section>
      ) : null}

      {booking.canReview ? <ReviewForm base={base} firmName={booking.firm.name} /> : null}

      {booking.reported ? (
        <p className="rounded-xl border bg-muted/50 px-4 py-3 text-sm">
          We have your report about this booking. A person at Get A Lawyer will reply by email
          within 24 hours.
        </p>
      ) : (
        <button
          type="button"
          onClick={() => setOpen("report")}
          className="inline-flex min-h-11 w-fit items-center gap-2 text-sm text-muted-foreground underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <Flag className="size-4" aria-hidden /> Something went wrong? Report a problem
        </button>
      )}

      <Dialog {...dialog("cancel")}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel this appointment?</DialogTitle>
            <DialogDescription>
              {booking.serviceName} on {formatLongDay(booking.startsAt)} at{" "}
              {formatTime(booking.startsAt)}.
            </DialogDescription>
          </DialogHeader>
          <p
            className={cn(
              "rounded-lg px-3.5 py-3 text-sm font-medium",
              paid > 0 && booking.cancelRefundPence === 0
                ? "bg-destructive/10 text-destructive"
                : "bg-ok-soft text-ok",
            )}
          >
            {refundLine}
          </p>
          <FormError message={form.error} />
          <DialogFooter>
            <Button variant="outline" className="h-11" onClick={close}>
              Keep it
            </Button>
            <Button variant="destructive" className="h-11" disabled={form.busy} onClick={cancel}>
              {form.busy ? "Cancelling…" : "Cancel appointment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog {...dialog("move")}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Move to another time</DialogTitle>
            <DialogDescription>
              Same lawyer, same price. {paid > 0 ? "Your payment moves with it. " : ""}Your old time
              is given up.
            </DialogDescription>
          </DialogHeader>
          {open === "move" ? (
            <SlotPicker path={`${base}/slots`} value={slot} onPick={setSlot} />
          ) : null}
          <FormError message={form.error} />
          <DialogFooter>
            <Button variant="outline" className="h-11" onClick={close}>
              Keep my time
            </Button>
            <Button className="h-11" disabled={!slot || form.busy} onClick={move}>
              {form.busy
                ? "Moving…"
                : slot
                  ? `Move to ${formatDateTime(slot.start)}`
                  : "Choose a time"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog {...dialog("report")}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Report a problem</DialogTitle>
            <DialogDescription>
              This goes to the Get A Lawyer team, not to the firm. We reply within 24 hours.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={report} className="grid gap-4" noValidate>
            <TextAreaField
              label="What happened?"
              name="message"
              required
              maxLength={2000}
              hint="For example: the lawyer did not call, or you were charged twice."
              error={form.fields.message}
            />
            <FormError message={form.fields.message ? undefined : form.error} />
            <DialogFooter>
              <Button type="button" variant="outline" className="h-11" onClick={close}>
                Close
              </Button>
              <Button type="submit" className="h-11" disabled={form.busy}>
                {form.busy ? "Sending…" : "Send report"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

const WORDS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];

function ReviewForm({ base, firmName }: { base: string; firmName: string }) {
  const router = useRouter();
  const [rating, setRating] = useState(0);
  const form = useFormAction();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const comment = String(new FormData(event.currentTarget).get("comment") ?? "").trim();
    const ok = await form.run(() =>
      api(`${base}/review`, { method: "POST", json: { rating, ...(comment ? { comment } : {}) } }),
    );
    if (!ok) return;
    toast.success("Thank you for your review.");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="grid gap-4 rounded-2xl border p-5" noValidate>
      <div>
        <h2 className="font-sans text-base font-semibold">How was your appointment?</h2>
        <p className="text-sm text-muted-foreground">
          Your review helps other people choose. It is shown with {firmName}.
        </p>
      </div>
      <fieldset className="flex flex-wrap items-center gap-3">
        <legend className="sr-only">Your rating</legend>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((star) => (
            <label key={star} className="cursor-pointer">
              <input
                type="radio"
                name="rating"
                value={star}
                checked={rating === star}
                onChange={() => setRating(star)}
                className="peer sr-only"
              />
              <span className="sr-only">
                {star} out of 5, {WORDS[star]}
              </span>
              <Star
                aria-hidden
                className={cn(
                  "size-11 rounded-lg p-1.5 peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50",
                  star <= rating ? "fill-warn text-warn" : "text-muted-foreground/50",
                )}
              />
            </label>
          ))}
        </div>
        <span className="text-sm font-medium" aria-live="polite">
          {WORDS[rating]}
        </span>
      </fieldset>
      <TextAreaField
        label="Anything to add? (optional)"
        name="comment"
        maxLength={1000}
        className="min-h-20"
        hint="Please do not include private details about your case."
        error={form.fields.comment}
      />
      <FormError message={form.fields.rating ?? form.error} />
      <Button type="submit" size="touch" className="w-fit" disabled={rating === 0 || form.busy}>
        {form.busy ? "Sending…" : "Send review"}
      </Button>
    </form>
  );
}
