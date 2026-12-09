"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { type OnboardingDto, REGULATOR_SHORT } from "@gal/shared";
import { formatDate } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { PageHeader, useMe } from "@/components/app-shell";
import { ErrorState, LoadingBlock } from "@/components/states";
import { FirmStatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const nextSteps = (register: string, individual: boolean) => [
  `We look ${individual ? "you" : "your firm"} up on the ${register} register.`,
  "We call or email the contact details shown on the register, not the ones typed at sign-up.",
  ...(individual ? ["We see your photo ID on a short video call that you book."] : []),
  individual
    ? "You get an email as soon as you are approved, usually within two working days."
    : "You get an email as soon as the firm is approved, usually within two working days.",
];

export default function WaitingPage() {
  const me = useMe();
  const state = useApi<OnboardingDto>("/portal/onboarding");
  const individual = me.firm?.accountType === "individual";
  const NEXT = nextSteps(me.firm ? REGULATOR_SHORT[me.firm.regulator] : "SRA", individual);

  return (
    <>
      <PageHeader title={individual ? "Account review" : "Firm review"}>{me.firm?.name}</PageHeader>
      {state.error ? (
        <ErrorState error={state.error} onRetry={state.reload} />
      ) : !state.data ? (
        <LoadingBlock rows={3} />
      ) : (
        <Card className="max-w-2xl">
          <CardHeader>
            <CardDescription>
              {state.data.submittedAt
                ? `Sent for review on ${formatDate(state.data.submittedAt)}`
                : "Not sent for review yet"}
            </CardDescription>
            <CardTitle className="flex flex-wrap items-center gap-2">
              Status <FirmStatusBadge status={state.data.status} />
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm">
            {state.data.status === "pending" ? (
              <>
                <p className="font-medium">What happens next</p>
                <ol className="grid list-decimal gap-2 pl-5 text-muted-foreground">
                  {NEXT.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ol>
                {individual ? (
                  <>
                    <p className="text-muted-foreground">
                      One step is yours: a short video call so we can see your photo ID.
                    </p>
                    <Link
                      href="/portal/video-check"
                      className={buttonVariants({ className: "h-11 w-fit" })}
                    >
                      Book your video check <ArrowRight aria-hidden />
                    </Link>
                  </>
                ) : (
                  <>
                    <p className="text-muted-foreground">
                      While you wait you can invite your lawyers, so they are checked at the same
                      time.
                    </p>
                    <Link
                      href="/portal/team"
                      className={buttonVariants({ className: "h-11 w-fit" })}
                    >
                      Invite lawyers <ArrowRight aria-hidden />
                    </Link>
                  </>
                )}
              </>
            ) : state.data.status === "rejected" ? (
              <>
                <p>
                  <span className="font-medium text-destructive">
                    We could not approve your firm yet.
                  </span>{" "}
                  Reason: {state.data.rejectionReason ?? "no reason was given."}
                </p>
                <Link
                  href="/portal/onboarding"
                  className={buttonVariants({ className: "h-11 w-fit" })}
                >
                  Fix and resubmit <ArrowRight aria-hidden />
                </Link>
              </>
            ) : state.data.status === "suspended" ? (
              <p>
                <span className="font-medium text-destructive">Your firm is suspended.</span> It is
                hidden and cannot take new bookings. Reason:{" "}
                {state.data.suspendedReason ?? "no reason was given."}
              </p>
            ) : state.data.status === "approved" ? (
              <p className="text-muted-foreground">
                Your firm is verified. Its page goes live once it has at least one service and one
                approved lawyer.
              </p>
            ) : (
              <>
                <p className="text-muted-foreground">
                  Finish the set-up steps, then send the firm for review.
                </p>
                <Link
                  href="/portal/onboarding"
                  className={buttonVariants({ className: "h-11 w-fit" })}
                >
                  Continue set-up <ArrowRight aria-hidden />
                </Link>
              </>
            )}
          </CardContent>
        </Card>
      )}
    </>
  );
}
