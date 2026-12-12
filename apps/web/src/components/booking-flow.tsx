"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Clock, ShieldCheck } from "lucide-react";
import { regulatorName } from "@/components/register-link";
import { loadStripe, type Stripe, type StripeElements } from "@stripe/stripe-js";
import {
  type BookingSource,
  type BookingTokenDto,
  type CheckoutDto,
  CRISIS_NOTICE,
  FEE_DISCLOSURE,
  type FirmPageDto,
  type PublicServiceDto,
  SERVICE_MODE_LABELS,
  type ServiceMode,
  type SlotDto,
} from "@gal/shared";
import { api, asApiError } from "@/lib/api";
import { formatDuration, formatLongDay, formatPounds, formatTime, priceLine } from "@/lib/format";
import { useFormAction } from "@/lib/use-form";
import { cn } from "@/lib/utils";
import { Picture } from "./firm-card";
import { FormError, Honeypot, TextAreaField, TextField, TickField } from "./form";
import { SlotPicker } from "./slot-picker";
import { Turnstile } from "./turnstile";
import { Button } from "./ui/button";

type Step = "service" | "mode" | "lawyer" | "time" | "details" | "check" | "pay";
const TITLES: Record<Step, string> = {
  service: "What would you like to book?",
  mode: "How would you like to talk?",
  lawyer: "Who would you like to see?",
  time: "Pick a day and time",
  details: "Your details",
  check: "Check your booking",
  pay: "Pay",
};
const MODE_NOTES: Record<ServiceMode, string> = {
  video: "On your phone or computer. Nothing to install.",
  phone: "The lawyer calls the number you give us.",
  in_person: "At the firm's office.",
};

interface Answers {
  serviceId?: string;
  mode?: ServiceMode;
  /** "any" = whoever is free. */
  lawyerId?: string;
  slot?: SlotDto;
  name: string;
  email: string;
  phone: string;
  summary: string;
  terms: boolean;
  crisis: boolean;
}

/** What the card is charged when the client books. */
const dueNow = (service: PublicServiceDto): number =>
  service.priceType === "free"
    ? 0
    : service.priceType === "deposit"
      ? (service.depositPence ?? service.pricePence)
      : service.pricePence;

/** A big, tappable choice. */
export function Choice({
  title,
  note,
  aside,
  selected,
  onClick,
  picture,
}: {
  title: string;
  note?: string;
  aside?: string;
  selected: boolean;
  onClick: () => void;
  picture?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "flex min-h-16 w-full items-center gap-3 rounded-xl border bg-card p-4 text-left outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
        selected ? "border-primary ring-1 ring-primary" : "hover:border-primary/60",
      )}
    >
      {picture}
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{title}</span>
        {note ? <span className="block text-sm text-muted-foreground">{note}</span> : null}
      </span>
      {aside ? <span className="shrink-0 font-semibold tabular-nums">{aside}</span> : null}
    </button>
  );
}

/** Stripe's own payment form. Card details go straight to Stripe and never touch our server. */
export function PayForm({
  checkout,
  onPaid,
  onTaken,
  hold,
}: {
  checkout: CheckoutDto;
  onPaid: (token: string) => void;
  onTaken: (message: string) => void;
  /** Talk now (C-14): the card is held and charged only when the call starts. */
  hold?: boolean;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const stripeRef = useRef<{ stripe: Stripe; elements: StripeElements }>(null);
  const [ready, setReady] = useState(false);
  const form = useFormAction();
  const { clientSecret, publishableKey, standIn } = checkout;

  useEffect(() => {
    if (!clientSecret || !publishableKey) return;
    let cancelled = false;
    let unmount: (() => void) | undefined;
    void loadStripe(publishableKey).then((stripe) => {
      if (cancelled || !stripe || !holder.current) return;
      const elements = stripe.elements({ clientSecret });
      const element = elements.create("payment");
      element.mount(holder.current);
      element.on("ready", () => setReady(true));
      stripeRef.current = { stripe, elements };
      unmount = () => element.destroy();
    });
    return () => {
      cancelled = true;
      unmount?.();
    };
  }, [clientSecret, publishableKey]);

  async function pay() {
    form.setError(undefined);
    try {
      if (!standIn) {
        const loaded = stripeRef.current;
        if (!loaded) throw new Error("The payment form is still loading.");
        const result = await loaded.stripe.confirmPayment({
          elements: loaded.elements,
          redirect: "if_required",
          confirmParams: {
            return_url: `${window.location.origin}/booking/return?checkout=${checkout.checkoutId}`,
          },
        });
        if (result.error)
          throw new Error(result.error.message ?? "The payment did not go through.");
      }
      const done = await api<BookingTokenDto>(`/public/checkouts/${checkout.checkoutId}/confirm`, {
        method: "POST",
      });
      onPaid(done.token);
    } catch (e) {
      const error = asApiError(e);
      if (
        error.status === 409 &&
        (error.message.includes("taken") || error.message.includes("not been charged"))
      ) {
        onTaken(error.message);
      } else throw e;
    }
  }

  return (
    <div className="grid gap-4">
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Clock className="size-4 shrink-0" aria-hidden />
        {hold
          ? `The lawyer is kept for you until ${formatTime(checkout.expiresAt)}.`
          : `We are holding your time until ${formatTime(checkout.expiresAt)}.`}
      </p>
      {standIn ? (
        <p className="rounded-lg border border-warn/40 bg-warn-soft px-3 py-2.5 text-sm">
          Stripe is not connected on this machine, so there is no card form. The button below marks
          a test {hold ? "card hold" : "payment"} as made.
        </p>
      ) : !publishableKey ? (
        <FormError message="The Stripe publishable key is missing, so the payment form cannot load." />
      ) : (
        <div ref={holder} className="min-h-32 rounded-xl border bg-card p-3" />
      )}
      <FormError message={form.error} />
      <Button
        size="touch"
        className="w-full sm:w-fit"
        disabled={form.busy || (!standIn && !ready)}
        onClick={() => form.run(pay)}
      >
        {form.busy
          ? hold
            ? "Checking your card…"
            : "Paying…"
          : hold
            ? `Hold ${formatPounds(checkout.payPence)} and ask the lawyer${standIn ? " (test)" : ""}`
            : `Pay ${formatPounds(checkout.payPence)}${standIn ? " (test payment)" : ""}`}
      </Button>
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <ShieldCheck className="size-4 shrink-0" aria-hidden />
        {hold
          ? "You're not charged until the call starts. No call, no charge."
          : "Paid securely through Stripe, straight to the firm."}
      </p>
    </div>
  );
}

/**
 * C-17: service → how → who → when → details → check → pay, one screen each. A step with only
 * one possible answer is skipped. Going back keeps every answer.
 */
export function BookingFlow({
  firm,
  source,
  initialServiceId,
}: {
  firm: FirmPageDto;
  source: BookingSource;
  initialServiceId?: string;
}) {
  const router = useRouter();
  const preset = firm.services.find((service) => service.id === initialServiceId);
  const [answers, setAnswers] = useState<Answers>({
    serviceId: preset?.id,
    mode: preset?.modes.length === 1 ? preset.modes[0] : undefined,
    lawyerId: preset?.lawyerIds.length === 1 ? preset.lawyerIds[0] : undefined,
    name: "",
    email: "",
    phone: "",
    summary: "",
    terms: false,
    crisis: false,
  });
  const [checkout, setCheckout] = useState<CheckoutDto>();
  const [turnstileToken, setTurnstileToken] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const form = useFormAction();
  const heading = useRef<HTMLHeadingElement>(null);

  const service = firm.services.find((one) => one.id === answers.serviceId);
  const lawyers = firm.lawyers.filter((lawyer) => service?.lawyerIds.includes(lawyer.id));
  const steps: Step[] = [
    "service",
    ...(service && service.modes.length > 1 ? (["mode"] as const) : []),
    ...(service && lawyers.length > 1 ? (["lawyer"] as const) : []),
    "time",
    "details",
    "check",
    ...(service && dueNow(service) > 0 ? (["pay"] as const) : []),
  ];
  const [step, setStep] = useState<Step>(preset ? (steps[1] ?? "time") : "service");
  const index = Math.max(steps.indexOf(step), 0);
  const set = (next: Partial<Answers>) => setAnswers((current) => ({ ...current, ...next }));

  function go(to: Step) {
    setStep(to);
    setNotice(undefined);
    form.setError(undefined);
    // The new step's heading takes the focus, so a screen reader says where the person is.
    requestAnimationFrame(() => heading.current?.focus());
  }
  const next = (from: Step = step, list: Step[] = steps) =>
    go(list[list.indexOf(from) + 1] ?? "check");

  function pickService(picked: PublicServiceDto) {
    const who = firm.lawyers.filter((lawyer) => picked.lawyerIds.includes(lawyer.id));
    set({
      serviceId: picked.id,
      mode: picked.modes.length === 1 ? picked.modes[0] : undefined,
      lawyerId: who.length === 1 ? who[0]!.id : undefined,
      slot: undefined,
    });
    go(picked.modes.length > 1 ? "mode" : who.length > 1 ? "lawyer" : "time");
  }

  async function submit() {
    if (!service || !answers.mode || !answers.slot) return;
    setNotice(undefined);
    try {
      const started = await api<CheckoutDto>(`/public/firms/${firm.slug}/checkouts`, {
        method: "POST",
        json: {
          serviceId: service.id,
          mode: answers.mode,
          ...(answers.lawyerId && answers.lawyerId !== "any" ? { lawyerId: answers.lawyerId } : {}),
          start: answers.slot.start,
          name: answers.name,
          email: answers.email,
          phone: answers.phone,
          ...(answers.summary.trim() ? { summary: answers.summary } : {}),
          acceptTerms: answers.terms,
          crisisAccepted: answers.crisis,
          source,
          turnstileToken,
        },
      });
      if (started.bookingToken) {
        router.push(`/booking/${started.bookingToken}`);
        return;
      }
      setCheckout(started);
      go("pay");
    } catch (e) {
      const error = asApiError(e);
      if (error.status === 409 && error.message.includes("taken")) {
        taken(error.message);
        return;
      }
      // A problem with a detail goes back to the details screen, where it is shown.
      if (["name", "email", "phone", "summary"].some((field) => field in error.fields)) {
        setStep("details");
      }
      throw e;
    }
  }

  function taken(message: string) {
    set({ slot: undefined });
    setCheckout(undefined);
    go("time");
    setNotice(message);
  }

  const canGoBack = index > 0 && !form.busy;
  const mayContinue =
    step === "time"
      ? Boolean(answers.slot)
      : step === "details"
        ? answers.name.trim().length > 1 && answers.email.includes("@") && answers.phone.length > 8
        : true;

  return (
    <div className="grid items-start gap-8 py-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="grid gap-6">
        <div className="grid gap-3">
          <div className="flex min-h-11 items-center justify-between gap-3">
            {canGoBack ? (
              <Button
                variant="ghost"
                className="-ml-2.5 h-11 px-2.5"
                onClick={() => go(steps[index - 1]!)}
              >
                <ArrowLeft aria-hidden /> Back
              </Button>
            ) : (
              <span />
            )}
            <p className="text-sm text-muted-foreground">
              Step {index + 1} of {steps.length}
            </p>
          </div>
          <div
            role="progressbar"
            aria-label="Booking progress"
            aria-valuemin={1}
            aria-valuemax={steps.length}
            aria-valuenow={index + 1}
            className="h-1.5 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none"
              style={{ width: `${((index + 1) / steps.length) * 100}%` }}
            />
          </div>
          <h1
            ref={heading}
            tabIndex={-1}
            className="mt-2 text-2xl font-semibold tracking-tight outline-none sm:text-3xl"
          >
            {TITLES[step]}
          </h1>
        </div>

        {notice ? (
          <p
            role="alert"
            className="rounded-lg border border-warn/40 bg-warn-soft px-3 py-2.5 text-sm"
          >
            {notice}
          </p>
        ) : null}

        {step === "service" ? (
          firm.services.length === 0 ? (
            <p className="text-muted-foreground">This firm has nothing to book online yet.</p>
          ) : (
            <ul className="grid gap-2.5">
              {firm.services.map((one) => (
                <li key={one.id}>
                  <Choice
                    title={one.name}
                    note={`${one.area}, ${formatDuration(one.durationMinutes)}, ${one.modes
                      .map((mode) => SERVICE_MODE_LABELS[mode].toLowerCase())
                      .join(" or ")}`}
                    aside={priceLine(one)}
                    selected={one.id === answers.serviceId}
                    onClick={() => pickService(one)}
                  />
                </li>
              ))}
            </ul>
          )
        ) : null}

        {step === "mode" && service ? (
          <ul className="grid gap-2.5">
            {service.modes.map((mode) => (
              <li key={mode}>
                <Choice
                  title={SERVICE_MODE_LABELS[mode]}
                  note={
                    mode === "in_person" && firm.offices[0]
                      ? `${firm.offices[0].line1}, ${firm.offices[0].town} ${firm.offices[0].postcode}`
                      : MODE_NOTES[mode]
                  }
                  selected={answers.mode === mode}
                  onClick={() => {
                    set({ mode });
                    next("mode");
                  }}
                />
              </li>
            ))}
          </ul>
        ) : null}

        {step === "lawyer" && service ? (
          <ul className="grid gap-2.5">
            <li>
              <Choice
                title="Any lawyer"
                note="The most times to choose from."
                selected={answers.lawyerId === "any"}
                onClick={() => {
                  set({ lawyerId: "any", slot: undefined });
                  next("lawyer");
                }}
              />
            </li>
            {lawyers.map((lawyer) => (
              <li key={lawyer.id}>
                <Choice
                  title={lawyer.name}
                  note={lawyer.languages.join(", ")}
                  picture={
                    <Picture fileId={lawyer.photoFileId} name={lawyer.name} className="size-11" />
                  }
                  selected={answers.lawyerId === lawyer.id}
                  onClick={() => {
                    set({ lawyerId: lawyer.id, slot: undefined });
                    next("lawyer");
                  }}
                />
              </li>
            ))}
          </ul>
        ) : null}

        {step === "time" && service ? (
          <>
            <SlotPicker
              path={`/public/firms/${firm.slug}/slots?${new URLSearchParams({
                serviceId: service.id,
                ...(answers.lawyerId && answers.lawyerId !== "any"
                  ? { lawyerId: answers.lawyerId }
                  : {}),
              })}`}
              value={answers.slot}
              onPick={(slot) => set({ slot })}
            />
            <Button
              size="touch"
              className="w-full sm:w-fit"
              disabled={!mayContinue}
              onClick={() => next()}
            >
              Continue
            </Button>
          </>
        ) : null}

        {step === "details" ? (
          <form
            className="grid max-w-xl gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              next();
            }}
          >
            <TextField
              label="Full name"
              name="name"
              autoComplete="name"
              required
              maxLength={100}
              value={answers.name}
              onChange={(e) => set({ name: e.target.value })}
              error={form.fields.name}
            />
            <TextField
              label="Email"
              name="email"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              hint="Your confirmation and booking link go here."
              value={answers.email}
              onChange={(e) => set({ email: e.target.value })}
              error={form.fields.email}
            />
            <TextField
              label="UK mobile number"
              name="phone"
              type="tel"
              autoComplete="tel"
              required
              maxLength={20}
              hint={
                answers.mode === "phone"
                  ? "The lawyer calls you on this number."
                  : "For your text reminder."
              }
              value={answers.phone}
              onChange={(e) => set({ phone: e.target.value })}
              error={form.fields.phone}
            />
            <TextAreaField
              label="What is it about? (optional)"
              name="summary"
              maxLength={1000}
              hint="A few lines help the lawyer prepare. Only the firm sees this."
              value={answers.summary}
              onChange={(e) => set({ summary: e.target.value })}
              error={form.fields.summary}
            />
            <Button type="submit" size="touch" className="w-full sm:w-fit" disabled={!mayContinue}>
              Continue
            </Button>
          </form>
        ) : null}

        {step === "check" && service && answers.slot && answers.mode ? (
          <form
            className="relative grid max-w-xl gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void form.run(submit);
            }}
          >
            <Honeypot />
            <dl className="divide-y rounded-xl border bg-card text-sm">
              {(
                [
                  ["Name", answers.name],
                  ["Email", answers.email],
                  ["Phone", answers.phone],
                  ...(answers.summary.trim() ? [["About", answers.summary]] : []),
                ] as [string, string][]
              ).map(([label, value]) => (
                <div key={label} className="flex gap-4 px-4 py-3">
                  <dt className="w-16 shrink-0 text-muted-foreground">{label}</dt>
                  <dd className="min-w-0 flex-1 break-words whitespace-pre-line">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="rounded-xl bg-secondary px-4 py-3 text-sm">
              {service.priceType === "free" ? (
                <p>
                  <strong>Free.</strong> No card is needed.
                </p>
              ) : service.priceType === "deposit" ? (
                <p>
                  You pay a <strong>{formatPounds(dueNow(service))} deposit</strong> now. The other{" "}
                  {formatPounds(service.pricePence - dueNow(service))} is paid to the firm directly.
                </p>
              ) : (
                <p>
                  You pay <strong>{formatPounds(service.pricePence)}</strong> now. Nothing is added
                  on top.
                </p>
              )}
            </div>
            <div className="grid gap-1">
              <TickField
                name="terms"
                required
                checked={answers.terms}
                onChange={(e) => set({ terms: e.target.checked })}
                error={form.fields.acceptTerms}
              >
                I agree to the{" "}
                <Link href="/legal/terms" target="_blank" className="underline underline-offset-4">
                  terms of use
                </Link>{" "}
                and have read the{" "}
                <Link
                  href="/legal/privacy"
                  target="_blank"
                  className="underline underline-offset-4"
                >
                  privacy policy
                </Link>
                .
              </TickField>
              {service.crisis ? (
                <TickField
                  name="crisis"
                  required
                  checked={answers.crisis}
                  onChange={(e) => set({ crisis: e.target.checked })}
                >
                  {CRISIS_NOTICE} In an emergency, call 999.
                </TickField>
              ) : null}
            </div>
            <Turnstile onToken={setTurnstileToken} />
            <FormError message={form.error} />
            <Button type="submit" size="touch" className="w-full sm:w-fit" disabled={form.busy}>
              {form.busy
                ? "One moment…"
                : dueNow(service) > 0
                  ? "Continue to payment"
                  : "Confirm booking"}
            </Button>
            <p className="text-sm text-muted-foreground">
              Get A Lawyer is a marketplace, not a law firm. Your advice comes from {firm.name}, and
              your contract is with them. {FEE_DISCLOSURE}
            </p>
          </form>
        ) : null}

        {step === "pay" && checkout ? (
          <div className="max-w-xl">
            <PayForm
              checkout={checkout}
              onPaid={(token) => router.push(`/booking/${token}`)}
              onTaken={taken}
            />
          </div>
        ) : null}
      </div>

      <aside aria-label="Your booking" className="rounded-2xl border bg-card lg:sticky lg:top-24">
        <div className="flex items-center gap-3 border-b p-4">
          <Picture fileId={firm.logoFileId} name={firm.name} className="size-11" />
          <div className="min-w-0">
            <p className="truncate font-semibold">{firm.name}</p>
            <p className="text-sm text-ok">
              Regulated by the {regulatorName(firm.register.regulator, firm.register.iaaLevel)}, no.{" "}
              {firm.register.number}
            </p>
          </div>
        </div>
        {service ? (
          <ul className="grid gap-2.5 p-4 text-sm">
            {(
              [
                [service.name, formatDuration(service.durationMinutes)],
                answers.mode ? [SERVICE_MODE_LABELS[answers.mode], null] : null,
                answers.lawyerId
                  ? [
                      answers.lawyerId === "any"
                        ? "Any lawyer"
                        : (lawyers.find((lawyer) => lawyer.id === answers.lawyerId)?.name ?? ""),
                      null,
                    ]
                  : null,
                answers.slot
                  ? [formatLongDay(answers.slot.start), `${formatTime(answers.slot.start)} UK time`]
                  : null,
              ] as ([string, string | null] | null)[]
            )
              .filter((row) => row !== null)
              .map(([main, sub]) => (
                <li key={main} className="flex gap-2.5">
                  <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                  <span>
                    <span className="font-medium">{main}</span>
                    {sub ? <span className="block text-muted-foreground">{sub}</span> : null}
                  </span>
                </li>
              ))}
            <li className="mt-1 flex items-baseline justify-between gap-3 border-t pt-3">
              <span className="text-muted-foreground">
                {service.priceType === "deposit" ? "Deposit to pay now" : "To pay now"}
              </span>
              <span className="font-heading text-xl font-semibold tabular-nums">
                {dueNow(service) === 0 ? "Free" : formatPounds(dueNow(service))}
              </span>
            </li>
          </ul>
        ) : (
          <p className="p-4 text-sm text-muted-foreground">
            Fixed prices, shown before you pay. You can book without an account.
          </p>
        )}
      </aside>
    </div>
  );
}
