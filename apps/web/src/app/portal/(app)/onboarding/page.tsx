"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import {
  type FirmProfileDto,
  ONBOARDING_STEPS,
  type OnboardingDto,
  type OnboardingStep,
} from "@gal/shared";
import { api } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { useFormAction } from "@/lib/use-form";
import { cn } from "@/lib/utils";
import { PageHeader, useMe, useReloadMe } from "@/components/app-shell";
import { CardPanel, PayoutsPanel } from "@/components/billing-panels";
import { DocumentUploadForm } from "@/components/documents";
import { FirmProfileForm, OfficesAreasForm } from "@/components/firm-forms";
import { FormError } from "@/components/form";
import { LegalAccept } from "@/components/legal-accept";
import { ErrorState, LoadingBlock } from "@/components/states";
import { DoneBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";

const SCREENS = [
  { title: "Profile", needs: ["profile"] },
  { title: "Offices and areas", needs: ["offices"] },
  { title: "Insurance, agreements and card", needs: ["insurance", "legal", "card"] },
  { title: "Payouts", needs: ["payouts"] },
  { title: "Send for review", needs: [] },
] as const satisfies readonly { title: string; needs: readonly OnboardingStep[] }[];

const STEP_LABELS: Record<OnboardingStep, string> = {
  profile: "Firm profile",
  offices: "Offices and areas of law",
  insurance: "Insurance document",
  legal: "Firm terms and Data Processing Agreement",
  card: "Card for fee invoices",
  payouts: "Payouts with Stripe",
};

const done = (state: OnboardingDto, screen: number): boolean =>
  SCREENS[screen]!.needs.every((step) => state.steps[step]);

function firstOpen(state: OnboardingDto): number {
  const index = SCREENS.findIndex((_, i) => i < 4 && !done(state, i));
  return index === -1 ? 4 : index;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-3">
      <h3 className="font-medium">{title}</h3>
      {children}
    </section>
  );
}

function Wizard({
  state,
  firm,
  reload,
}: {
  state: OnboardingDto;
  firm: FirmProfileDto;
  reload: () => void;
}) {
  const me = useMe();
  const router = useRouter();
  const reloadMe = useReloadMe();
  const isOwner = me.role === "owner";
  const [screen, setScreen] = useState(() =>
    new URLSearchParams(window.location.search).get("step") === "payouts" ? 3 : firstOpen(state),
  );
  const submit = useFormAction();
  const next = () => {
    reload();
    setScreen((current) => Math.min(current + 1, 4));
  };

  async function send() {
    const ok = await submit.run(() => api("/portal/onboarding/submit", { method: "POST" }));
    if (ok) {
      // So the menu picks up the firm's new status.
      reloadMe();
      router.replace("/portal/waiting");
    }
  }

  return (
    <>
      <nav aria-label="Set-up steps" className="mb-8">
        <p className="mb-3 text-sm text-muted-foreground">
          Step {screen + 1} of {SCREENS.length}
        </p>
        <ol className="flex gap-2">
          {SCREENS.map((item, index) => {
            const finished = index < 4 ? done(state, index) : state.status === "pending";
            return (
              <li key={item.title} className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setScreen(index)}
                  aria-current={index === screen ? "step" : undefined}
                  className="group grid w-full gap-2 rounded-lg text-left focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  <span
                    className={cn(
                      "h-1.5 rounded-full transition-colors",
                      index === screen ? "bg-primary" : finished ? "bg-ok" : "bg-muted",
                    )}
                  />
                  <span
                    className={cn(
                      "hidden items-center gap-1 truncate text-xs sm:flex",
                      index === screen ? "font-medium text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {finished ? (
                      <Check className="size-3.5 shrink-0 text-ok" aria-label="Done" />
                    ) : null}
                    <span className="truncate">{item.title}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <h2 className="mb-4 text-lg font-semibold">{SCREENS[screen]!.title}</h2>

      {screen === 0 ? (
        <FirmProfileForm firm={firm} onSaved={next} saveLabel="Save and continue" />
      ) : screen === 1 ? (
        <OfficesAreasForm firm={firm} onSaved={next} saveLabel="Save and continue" />
      ) : screen === 2 ? (
        <div className="grid gap-8">
          <Section title="1. Professional indemnity insurance">
            {state.steps.insurance ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <DoneBadge done /> Uploaded. You can replace it under Documents.
              </p>
            ) : (
              <DocumentUploadForm types={["insurance"]} onUploaded={reload} />
            )}
          </Section>
          <Section title="2. Firm terms and Data Processing Agreement">
            <LegalAccept onAccepted={reload} />
          </Section>
          <Section title="3. Card for fee invoices">
            <CardPanel isOwner={isOwner} onChanged={reload} />
          </Section>
          <Button
            size="touch"
            className="w-fit"
            disabled={!done(state, 2)}
            onClick={() => setScreen(3)}
          >
            Continue
          </Button>
        </div>
      ) : screen === 3 ? (
        <div className="grid gap-6">
          <PayoutsPanel isOwner={isOwner} returnTo="onboarding" onChanged={reload} />
          <Button
            size="touch"
            className="w-fit"
            disabled={!state.steps.payouts}
            onClick={() => setScreen(4)}
          >
            Continue
          </Button>
        </div>
      ) : (
        <div className="grid max-w-xl gap-4">
          {state.status === "rejected" && state.rejectionReason ? (
            <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm">
              <span className="font-medium text-destructive">Not approved last time.</span> Reason:{" "}
              {state.rejectionReason}
            </p>
          ) : null}
          <ul className="divide-y rounded-xl border bg-card">
            {ONBOARDING_STEPS.map((step) => (
              <li key={step} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                {STEP_LABELS[step]} <DoneBadge done={state.steps[step]} />
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">
            We then confirm your firm using the contact details on the SRA register, not the details
            typed here. This usually takes one or two working days.
          </p>
          <FormError message={submit.error} />
          {isOwner ? (
            <Button
              size="touch"
              className="w-fit"
              disabled={!state.canSubmit || submit.busy}
              onClick={send}
            >
              {submit.busy ? "Sending…" : "Send for review"}
            </Button>
          ) : (
            <p className="text-sm text-muted-foreground">
              Only the firm&apos;s owner can send the firm for review.
            </p>
          )}
        </div>
      )}
    </>
  );
}

export default function OnboardingPage() {
  const state = useApi<OnboardingDto>("/portal/onboarding");
  const firm = useApi<FirmProfileDto>("/portal/firm");
  const error = state.error ?? firm.error;
  const reload = () => {
    state.reload();
    firm.reload();
  };

  return (
    <>
      <PageHeader title="Set up your firm">
        Five short steps. Your answers are saved as you go.
      </PageHeader>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !state.data || !firm.data ? (
        <LoadingBlock />
      ) : state.data.status === "pending" || state.data.status === "approved" ? (
        <p className="text-sm text-muted-foreground">
          {state.data.status === "pending"
            ? "Your firm has been sent for review. You can still update it from the menu."
            : "Your firm is approved. Change its details from the menu."}
        </p>
      ) : (
        <Wizard state={state.data} firm={firm.data} reload={reload} />
      )}
    </>
  );
}
