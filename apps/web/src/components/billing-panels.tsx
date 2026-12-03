"use client";

import { useEffect, useRef, useState } from "react";
import { CreditCard, ExternalLink, Landmark } from "lucide-react";
import { loadStripe, type Stripe, type StripeElements } from "@stripe/stripe-js";
import { toast } from "sonner";
import type { CardDto, CardSetupDto, LinkDto, PayoutsDto } from "@gal/shared";
import { api, asApiError } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { useFormAction } from "@/lib/use-form";
import { FormError } from "./form";
import { ErrorState, LoadingBlock } from "./states";
import { DoneBadge } from "./status-badge";
import { Button } from "./ui/button";

const OWNER_ONLY = "Only the firm's owner can set this up.";

/** Stripe Express payouts: start or continue set-up, see the status, open the Stripe dashboard. */
export function PayoutsPanel({
  isOwner,
  returnTo,
  onChanged,
}: {
  isOwner: boolean;
  returnTo: "onboarding" | "payouts";
  onChanged?: () => void;
}) {
  const payouts = useApi<PayoutsDto>(isOwner ? "/portal/payouts" : null);
  const [state, setState] = useState<PayoutsDto>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const asked = useRef(false);
  const current = state ?? payouts.data;

  // Back from Stripe: ask once whether the account can be paid now.
  useEffect(() => {
    if (!payouts.data?.started || payouts.data.ready || asked.current) return;
    asked.current = true;
    api<PayoutsDto>("/portal/payouts/refresh", { method: "POST" })
      .then((next) => {
        setState(next);
        if (next.ready) onChanged?.();
      })
      .catch(() => undefined);
  }, [payouts.data, onChanged]);

  if (!isOwner) return <p className="text-sm text-muted-foreground">{OWNER_ONLY}</p>;
  if (payouts.error) return <ErrorState error={payouts.error} onRetry={payouts.reload} />;
  if (!current) return <LoadingBlock rows={2} />;

  async function open(path: string, json?: unknown) {
    setBusy(true);
    setError(undefined);
    try {
      const link = await api<LinkDto>(path, { method: "POST", json });
      window.location.assign(link.url);
    } catch (e) {
      setError(asApiError(e).message);
      setBusy(false);
    }
  }

  return (
    <div className="grid max-w-xl gap-4">
      <div className="flex items-start gap-3 rounded-xl border bg-card p-4">
        <Landmark className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1 text-sm">
          <p className="flex flex-wrap items-center gap-2 font-medium">
            Payouts with Stripe <DoneBadge done={current.ready} />
          </p>
          <p className="mt-1 text-muted-foreground">
            {current.ready
              ? "Client payments go to your firm's Stripe account, and Stripe pays them into your bank."
              : current.started
                ? "Stripe still needs some details before it can pay your firm."
                : "Clients pay your firm directly. Stripe asks for your firm's bank and identity details on its own secure pages."}
          </p>
        </div>
      </div>
      <FormError message={error} />
      {current.ready ? (
        <Button
          variant="outline"
          size="touch"
          className="w-fit"
          disabled={busy}
          onClick={() => open("/portal/payouts/dashboard")}
        >
          Open Stripe dashboard <ExternalLink aria-hidden />
        </Button>
      ) : (
        <Button
          size="touch"
          className="w-fit"
          disabled={busy}
          onClick={() => open("/portal/payouts/start", { returnTo })}
        >
          {busy ? "Opening Stripe…" : current.started ? "Continue set-up" : "Set up payouts"}
        </Button>
      )}
    </div>
  );
}

/** Stripe's own card fields, mounted into the page. Card numbers never touch our server. */
function StripeCardForm({
  setup,
  onDone,
  onCancel,
}: {
  setup: CardSetupDto;
  onDone: (card: CardDto) => void;
  onCancel: () => void;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const stripeRef = useRef<{ stripe: Stripe; elements: StripeElements }>(null);
  const [ready, setReady] = useState(false);
  const form = useFormAction();
  const { clientSecret, publishableKey } = setup;
  const standIn = clientSecret === null;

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

  async function save() {
    let card: CardDto | undefined;
    const ok = await form.run(async () => {
      let setupIntentId = "seti_standin";
      if (!standIn) {
        const loaded = stripeRef.current;
        if (!loaded) throw new Error("The card form is still loading.");
        const result = await loaded.stripe.confirmSetup({
          elements: loaded.elements,
          redirect: "if_required",
          confirmParams: { return_url: window.location.href },
        });
        if (result.error) throw new Error(result.error.message ?? "The card was not accepted.");
        setupIntentId = result.setupIntent.id;
      }
      card = await api<CardDto>("/portal/billing/card/confirm", {
        method: "POST",
        json: { setupIntentId },
      });
    });
    if (ok && card) onDone(card);
  }

  return (
    <div className="grid gap-4">
      {standIn ? (
        <p className="rounded-lg border border-warn/40 bg-warn-soft px-3 py-2.5 text-sm">
          Stripe is not connected on this machine, so there is no card form. Saving stores a
          stand-in test card (Visa ending 4242).
        </p>
      ) : !publishableKey ? (
        <FormError message="The Stripe publishable key is missing, so the card form cannot load." />
      ) : (
        <div ref={holder} className="min-h-24 rounded-lg border bg-card p-3" />
      )}
      <FormError message={form.error} />
      <div className="flex flex-wrap gap-2">
        <Button size="touch" disabled={form.busy || (!standIn && !ready)} onClick={save}>
          {form.busy ? "Saving…" : standIn ? "Save test card" : "Save card"}
        </Button>
        <Button variant="ghost" size="touch" disabled={form.busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** The card that pays the monthly fee invoice. Only the brand and last four digits are shown. */
export function CardPanel({ isOwner, onChanged }: { isOwner: boolean; onChanged?: () => void }) {
  const saved = useApi<CardDto>(isOwner ? "/portal/billing/card" : null);
  const [card, setCard] = useState<CardDto>();
  const [setup, setSetup] = useState<CardSetupDto>();
  const form = useFormAction();
  const current = card ?? saved.data;

  if (!isOwner) return <p className="text-sm text-muted-foreground">{OWNER_ONLY}</p>;
  if (saved.error) return <ErrorState error={saved.error} onRetry={saved.reload} />;
  if (!current) return <LoadingBlock rows={2} />;

  const start = () =>
    form.run(async () => {
      setSetup(await api<CardSetupDto>("/portal/billing/card/setup", { method: "POST" }));
    });

  return (
    <div className="grid max-w-xl gap-4">
      <div className="flex items-start gap-3 rounded-xl border bg-card p-4">
        <CreditCard className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1 text-sm">
          <p className="flex flex-wrap items-center gap-2 font-medium">
            Card for fee invoices <DoneBadge done={current.card !== null} />
          </p>
          <p className="mt-1 text-muted-foreground">
            {current.card ? (
              <>
                <span className="capitalize">{current.card.brand}</span> ending {current.card.last4}
                . Charged once a month for the fees on your invoice.
              </>
            ) : (
              "Nothing is charged now. The card pays the monthly invoice for new-client fees."
            )}
          </p>
        </div>
      </div>
      {setup ? (
        <StripeCardForm
          setup={setup}
          onCancel={() => setSetup(undefined)}
          onDone={(next) => {
            setCard(next);
            setSetup(undefined);
            toast.success("Card saved.");
            onChanged?.();
          }}
        />
      ) : (
        <>
          <FormError message={form.error} />
          <Button
            variant={current.card ? "outline" : "default"}
            size="touch"
            className="w-fit"
            disabled={form.busy}
            onClick={start}
          >
            {form.busy ? "Loading…" : current.card ? "Change card" : "Add a card"}
          </Button>
        </>
      )}
    </div>
  );
}
