"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import {
  type CheckoutDto,
  CRISIS_NOTICE,
  FEE_DISCLOSURE,
  type TalkNowMinutes,
  type TalkNowOptionsDto,
} from "@gal/shared";
import { api, asApiError } from "@/lib/api";
import { formatPounds } from "@/lib/format";
import { useFormAction } from "@/lib/use-form";
import { Choice, PayForm } from "./booking-flow";
import { BrowserWarning } from "./device-check";
import { OnlineBadge, Picture } from "./firm-card";
import { FormError, Honeypot, TextAreaField, TextField, TickField } from "./form";
import { Turnstile } from "./turnstile";
import { Button, buttonVariants } from "./ui/button";

type Step = "length" | "about" | "details" | "check" | "pay";
const TITLES: Record<Step, string> = {
  length: "How long would you like?",
  about: "What is it about?",
  details: "Your details",
  check: "Check and continue",
  pay: "Card check",
};
const STEPS: Step[] = ["length", "about", "details", "check", "pay"];

/**
 * C-10: length → what it is about → details → terms → card hold, one screen each. Going back
 * keeps every answer. The lawyer is asked only after the card hold is in place.
 */
export function TalkNowFlow({ options: first }: { options: TalkNowOptionsDto }) {
  const router = useRouter();
  const [options, setOptions] = useState(first);
  const { lawyer } = options;
  const [step, setStep] = useState<Step>("length");
  const [minutes, setMinutes] = useState<TalkNowMinutes>();
  const [areaId, setAreaId] = useState(options.areas.length === 1 ? options.areas[0]!.id : "");
  const [answers, setAnswers] = useState({ name: "", email: "", phone: "", summary: "" });
  const [terms, setTerms] = useState(false);
  const [crisis, setCrisis] = useState(false);
  const [checkout, setCheckout] = useState<CheckoutDto>();
  const [turnstileToken, setTurnstileToken] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const form = useFormAction();
  const heading = useRef<HTMLHeadingElement>(null);

  const block = options.blocks.find((one) => one.minutes === minutes);
  const area = options.areas.find((one) => one.id === areaId);
  const index = STEPS.indexOf(step);
  const set = (next: Partial<typeof answers>) => setAnswers((now) => ({ ...now, ...next }));

  function go(to: Step) {
    setStep(to);
    setNotice(undefined);
    form.setError(undefined);
    requestAnimationFrame(() => heading.current?.focus());
  }

  /** The lawyer was taken or went offline: back to the start with what is true now. */
  async function gone(message: string) {
    setCheckout(undefined);
    const fresh = await api<TalkNowOptionsDto>(`/public/lawyers/${lawyer.id}/talk-now`).catch(
      () => undefined,
    );
    if (fresh) setOptions(fresh);
    go("length");
    setNotice(message);
  }

  async function submit() {
    if (!block || !area) return;
    try {
      const started = await api<CheckoutDto>(`/public/lawyers/${lawyer.id}/talk-now`, {
        method: "POST",
        json: {
          minutes: block.minutes,
          areaId: area.id,
          ...answers,
          acceptTerms: terms,
          crisisAccepted: crisis,
          turnstileToken,
        },
      });
      setCheckout(started);
      go("pay");
    } catch (e) {
      const error = asApiError(e);
      if (error.status === 409) {
        await gone(error.message);
        return;
      }
      if (["name", "email", "phone"].some((field) => field in error.fields)) setStep("details");
      else if ("summary" in error.fields) setStep("about");
      throw e;
    }
  }

  if (!options.available) {
    return (
      <div className="grid max-w-xl gap-4 py-8">
        <h1 className="text-3xl font-semibold tracking-tight">Talk to {lawyer.name} now</h1>
        <p role="status" className="rounded-xl border bg-card p-4">
          {notice ?? options.reason} {notice ? null : "You have not been charged for anything."}
        </p>
        <div className="flex flex-wrap gap-3">
          <Link href="/find?online=1" className={buttonVariants({ size: "touch" })}>
            See who is online now
          </Link>
          <Link
            href={`/firms/${lawyer.firm.slug}/book`}
            className={buttonVariants({ variant: "outline", size: "touch" })}
          >
            Book an appointment instead
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="grid items-start gap-8 py-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="grid gap-6">
        <div className="grid gap-3">
          <div className="flex min-h-11 items-center justify-between gap-3">
            {index > 0 && !form.busy ? (
              <Button
                variant="ghost"
                className="-ml-2.5 h-11 px-2.5"
                onClick={() => {
                  // Leaving the card screen drops the hold; a new one is made on the way back.
                  if (step === "pay") setCheckout(undefined);
                  go(STEPS[index - 1]!);
                }}
              >
                <ArrowLeft aria-hidden /> Back
              </Button>
            ) : (
              <span />
            )}
            <p className="text-sm text-muted-foreground">
              Step {index + 1} of {STEPS.length}
            </p>
          </div>
          <div
            role="progressbar"
            aria-label="Progress"
            aria-valuemin={1}
            aria-valuemax={STEPS.length}
            aria-valuenow={index + 1}
            className="h-1.5 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none"
              style={{ width: `${((index + 1) / STEPS.length) * 100}%` }}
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

        {step === "length" ? (
          <>
            <BrowserWarning />
            <ul className="grid gap-2.5">
              {options.blocks.map((one) => (
                <li key={one.minutes}>
                  <Choice
                    title={`${one.minutes} minutes`}
                    note="By video, on your phone or computer. Nothing to install."
                    aside={formatPounds(one.pricePence)}
                    selected={minutes === one.minutes}
                    onClick={() => {
                      setMinutes(one.minutes);
                      go("about");
                    }}
                  />
                </li>
              ))}
            </ul>
            <p className="text-sm text-muted-foreground">
              The call ends by itself when the time is up.{" "}
              <Link href="/device-check" target="_blank" className="underline underline-offset-4">
                Test your camera and microphone
              </Link>{" "}
              first if you like.
            </p>
          </>
        ) : null}

        {step === "about" ? (
          <form
            className="grid max-w-xl gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              go("details");
            }}
          >
            {options.areas.length > 1 ? (
              <fieldset className="grid gap-2.5">
                <legend className="mb-2 text-sm font-medium">Area of law</legend>
                {options.areas.map((one) => (
                  <Choice
                    key={one.id}
                    title={one.name}
                    selected={areaId === one.id}
                    onClick={() => setAreaId(one.id)}
                  />
                ))}
              </fieldset>
            ) : null}
            <TextAreaField
              label="In a line or two, what do you need help with?"
              name="summary"
              required
              minLength={10}
              maxLength={1000}
              hint={`${lawyer.name} reads this before answering. Only the firm sees it.`}
              value={answers.summary}
              onChange={(e) => set({ summary: e.target.value })}
              error={form.fields.summary}
            />
            <Button
              type="submit"
              size="touch"
              className="w-full sm:w-fit"
              disabled={!area || answers.summary.trim().length < 10}
            >
              Continue
            </Button>
          </form>
        ) : null}

        {step === "details" ? (
          <form
            className="grid max-w-xl gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              go("check");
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
              hint="Your receipt and the link to your call go here."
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
              hint="In case the call drops."
              value={answers.phone}
              onChange={(e) => set({ phone: e.target.value })}
              error={form.fields.phone}
            />
            <Button
              type="submit"
              size="touch"
              className="w-full sm:w-fit"
              disabled={
                answers.name.trim().length < 2 ||
                !answers.email.includes("@") ||
                answers.phone.length < 9
              }
            >
              Continue
            </Button>
          </form>
        ) : null}

        {step === "check" && block && area ? (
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
                  ["About", `${area.name}: ${answers.summary}`],
                ] as [string, string][]
              ).map(([label, value]) => (
                <div key={label} className="flex gap-4 px-4 py-3">
                  <dt className="w-16 shrink-0 text-muted-foreground">{label}</dt>
                  <dd className="min-w-0 flex-1 break-words whitespace-pre-line">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="rounded-xl bg-secondary px-4 py-3 text-sm">
              <p>
                We hold <strong>{formatPounds(block.pricePence)}</strong> on your card.{" "}
                <strong>You&apos;re not charged until the call starts.</strong> If {lawyer.name}{" "}
                does not answer within 60 seconds, or the call does not start, the hold is released.
              </p>
            </div>
            <div className="grid gap-1">
              <TickField
                name="terms"
                required
                checked={terms}
                onChange={(e) => setTerms(e.target.checked)}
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
              {area.crisis ? (
                <TickField
                  name="crisis"
                  required
                  checked={crisis}
                  onChange={(e) => setCrisis(e.target.checked)}
                >
                  {CRISIS_NOTICE} In an emergency, call 999.
                </TickField>
              ) : null}
            </div>
            <Turnstile onToken={setTurnstileToken} />
            <FormError message={form.error} />
            <Button type="submit" size="touch" className="w-full sm:w-fit" disabled={form.busy}>
              {form.busy ? "One moment…" : "Continue to card check"}
            </Button>
            <p className="text-sm text-muted-foreground">
              Get A Lawyer is a marketplace, not a law firm. Your advice comes from{" "}
              {lawyer.firm.name}, and your contract is with them. {FEE_DISCLOSURE}
            </p>
          </form>
        ) : null}

        {step === "pay" && checkout ? (
          <div className="max-w-xl">
            <PayForm
              hold
              checkout={checkout}
              onPaid={(token) => router.push(`/booking/${token}/call`)}
              onTaken={(message) => void gone(message)}
            />
          </div>
        ) : null}
      </div>

      <aside aria-label="Your call" className="rounded-2xl border bg-card lg:sticky lg:top-24">
        <div className="flex items-center gap-3 border-b p-4">
          <Picture fileId={lawyer.photoFileId} name={lawyer.name} round className="size-11" />
          <div className="min-w-0">
            <p className="truncate font-semibold">{lawyer.name}</p>
            <p className="truncate text-sm text-muted-foreground">{lawyer.firm.name}</p>
          </div>
        </div>
        <dl className="grid gap-3 p-4 text-sm">
          <div>
            <OnlineBadge />
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Video call</dt>
            <dd className="font-medium">
              {block ? `${block.minutes} minutes` : "Choose a length"}
            </dd>
          </div>
          {area ? (
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">About</dt>
              <dd className="font-medium">{area.name}</dd>
            </div>
          ) : null}
          {block ? (
            <div className="flex justify-between gap-3 border-t pt-3">
              <dt className="text-muted-foreground">Price</dt>
              <dd className="font-semibold tabular-nums">{formatPounds(block.pricePence)}</dd>
            </div>
          ) : null}
        </dl>
      </aside>
    </div>
  );
}
