"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import {
  type FirmProfileDto,
  ONBOARDING_STEPS,
  type OnboardingDto,
  type OnboardingStep,
  REGULATOR_SHORT,
  type Regulator,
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
import { LawyerForm, type MyLawyer } from "@/components/lawyer-details";
import { LegalAccept } from "@/components/legal-accept";
import { EmptyState, ErrorState, LoadingBlock } from "@/components/states";
import { DoneBadge } from "@/components/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";

type ScreenKey = "lawyer" | "profile" | "offices" | "documents" | "payouts" | "send";
interface Screen {
  key: ScreenKey;
  title: string;
  needs: readonly OnboardingStep[];
}

const FIRM_SCREENS: Screen[] = [
  { key: "profile", title: "Profile", needs: ["profile"] },
  { key: "offices", title: "Offices and areas", needs: ["offices"] },
  {
    key: "documents",
    title: "Insurance, agreements and card",
    needs: ["insurance", "legal", "card"],
  },
  { key: "payouts", title: "Payouts", needs: ["payouts"] },
  { key: "send", title: "Send for review", needs: [] },
];

/** P-39: an individual lawyer sets up their own details and their practice in one go. */
const INDIVIDUAL_SCREENS: Screen[] = [
  { key: "lawyer", title: "Your lawyer details", needs: ["lawyer"] },
  { key: "profile", title: "Profile", needs: ["profile"] },
  { key: "offices", title: "Where you meet clients", needs: ["offices"] },
  {
    key: "documents",
    title: "Insurance, agreements and card",
    needs: ["insurance", "legal", "card"],
  },
  { key: "payouts", title: "Payouts", needs: ["payouts"] },
  { key: "send", title: "Send for review", needs: [] },
];

const STEP_LABELS: Record<OnboardingStep, string> = {
  lawyer: "Photo, areas of law and practising certificate",
  profile: "Profile",
  offices: "Offices and areas of law",
  insurance: "Insurance document",
  legal: "Firm terms and Data Processing Agreement",
  card: "Card for fee invoices",
  payouts: "Payouts with Stripe",
};

const done = (state: OnboardingDto, screen: Screen): boolean =>
  screen.needs.every((step) => state.steps[step]);

function firstOpen(state: OnboardingDto, screens: Screen[]): number {
  const index = screens.findIndex((screen) => screen.key !== "send" && !done(state, screen));
  return index === -1 ? screens.length - 1 : index;
}

/** Step 1 for individuals: the same form as under Settings, with the regulator fixed. */
function LawyerStep({ regulator, onSaved }: { regulator: Regulator; onSaved: () => void }) {
  const lawyer = useApi<MyLawyer | null>("/portal/me/lawyer");
  if (lawyer.error) return <ErrorState error={lawyer.error} onRetry={lawyer.reload} />;
  if (lawyer.loading && lawyer.data === undefined) return <LoadingBlock rows={3} />;
  const current = lawyer.data ?? null;
  return (
    <LawyerForm
      key={current?.id ?? "new"}
      current={current}
      lockedRegulator={regulator}
      saveLabel="Save and continue"
      onSaved={onSaved}
    />
  );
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
  const individual = firm.accountType === "individual";
  const screens = individual ? INDIVIDUAL_SCREENS : FIRM_SCREENS;
  const indexOf = (key: ScreenKey) => screens.findIndex((item) => item.key === key);
  const [screen, setScreen] = useState(() =>
    new URLSearchParams(window.location.search).get("step") === "payouts"
      ? indexOf("payouts")
      : firstOpen(state, screens),
  );
  const current = screens[screen]!;
  const submit = useFormAction();
  const next = () => {
    reload();
    setScreen((at) => Math.min(at + 1, screens.length - 1));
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
          Step {screen + 1} of {screens.length}
        </p>
        <ol className="flex gap-2">
          {screens.map((item, index) => {
            const finished = item.key === "send" ? state.status === "pending" : done(state, item);
            return (
              <li key={item.title} className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setScreen(index)}
                  aria-current={index === screen ? "step" : undefined}
                  aria-label={`${item.title}${finished ? ", done" : ""}`}
                  className="group grid min-h-11 w-full content-center gap-2 rounded-lg text-left focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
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

      <h2 className="mb-4 text-lg font-semibold">{current.title}</h2>

      {current.key === "lawyer" ? (
        <LawyerStep regulator={firm.register.regulator} onSaved={next} />
      ) : current.key === "profile" ? (
        <FirmProfileForm firm={firm} onSaved={next} saveLabel="Save and continue" />
      ) : current.key === "offices" ? (
        <OfficesAreasForm firm={firm} onSaved={next} saveLabel="Save and continue" />
      ) : current.key === "documents" ? (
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
            disabled={!done(state, current)}
            onClick={() => setScreen(indexOf("payouts"))}
          >
            Continue
          </Button>
        </div>
      ) : current.key === "payouts" ? (
        <div className="grid gap-6">
          <PayoutsPanel isOwner={isOwner} returnTo="onboarding" onChanged={reload} />
          <Button
            size="touch"
            className="w-fit"
            disabled={!state.steps.payouts}
            onClick={() => setScreen(indexOf("send"))}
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
            {ONBOARDING_STEPS.filter((step) => step !== "lawyer" || individual).map((step) => (
              <li key={step} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                {STEP_LABELS[step]} <DoneBadge done={state.steps[step]} />
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">
            {individual
              ? `We then check you on the ${REGULATOR_SHORT[firm.register.regulator]} register and contact you using the details there, not the details typed here. This usually takes one or two working days.`
              : `We then confirm your firm using the contact details on the ${REGULATOR_SHORT[firm.register.regulator]} register, not the details typed here. This usually takes one or two working days.`}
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
  const me = useMe();
  const individual = me.firm?.accountType === "individual";
  const state = useApi<OnboardingDto>("/portal/onboarding");
  const firm = useApi<FirmProfileDto>("/portal/firm");
  const sent = state.data?.status === "pending" || state.data?.status === "approved";
  const error = state.error ?? firm.error;
  const reload = () => {
    state.reload();
    firm.reload();
  };

  return (
    <>
      <PageHeader title={individual ? "Set up your account" : "Set up your firm"}>
        {sent
          ? null
          : `${individual ? "Six" : "Five"} short steps. Your answers are saved as you go.`}
      </PageHeader>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !state.data || !firm.data ? (
        <LoadingBlock />
      ) : sent ? (
        <EmptyState
          title={state.data.status === "pending" ? "Sent for review" : "Approved"}
          action={
            <Link
              href={state.data.status === "pending" ? "/portal/waiting" : "/portal"}
              className={buttonVariants({ size: "touch" })}
            >
              {state.data.status === "pending"
                ? "See where your review is"
                : "Go to your dashboard"}
            </Link>
          }
        >
          {state.data.status === "pending"
            ? `We are checking your ${individual ? "details" : "firm"}. You can still change ${individual ? "them" : "its details"} from the menu.`
            : `Change your ${individual ? "details" : "firm's details"} from the menu.`}
        </EmptyState>
      ) : (
        <Wizard state={state.data} firm={firm.data} reload={reload} />
      )}
    </>
  );
}
