"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { type FirmStatus, FIRM_MANAGERS, REGULATOR_SHORT, ROLE_LABELS } from "@gal/shared";
import { PageHeader, useMe } from "@/components/app-shell";
import { MonthStats } from "@/components/firm-billing";
import { OnlineSwitch } from "@/components/lawyer-live";
import { FirmStatusBadge, LawyerStatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** What the account's review status means, for a firm or an individual lawyer. */
function statusNote(status: FirmStatus, individual: boolean, register: string): string {
  const who = individual ? "your account" : "your firm";
  const Who = individual ? "Your account" : "Your firm";
  return {
    draft: `Finish the set-up steps and send ${who} for review. We confirm every account with the contact details on the ${register} register before it goes live.`,
    pending: `We are confirming ${who} with the contact details on the ${register} register.`,
    approved: `${Who} is verified.`,
    rejected: `${Who} was not approved yet. See the reason, fix it and send it again.`,
    suspended: `${Who} is suspended: it is hidden and cannot take new bookings.`,
  }[status];
}

export default function PortalHome() {
  const me = useMe();
  const firm = me.firm;
  if (!firm) return null;
  const manages = (FIRM_MANAGERS as readonly string[]).includes(me.role);
  const individual = firm.accountType === "individual";

  return (
    <>
      <PageHeader title={`Hello, ${me.name.split(" ")[0]}`}>
        {individual ? "Individual lawyer" : `${firm.name} · ${ROLE_LABELS[me.role]}`}
      </PageHeader>
      {manages && firm.status === "approved" ? <MonthStats /> : null}
      <div className="grid gap-4 md:grid-cols-2">
        {me.lawyer ? <OnlineSwitch /> : null}
        <Card>
          <CardHeader>
            <CardDescription>{individual ? "Your account" : "Firm"}</CardDescription>
            <CardTitle className="flex flex-wrap items-center gap-2">
              {firm.name} <FirmStatusBadge status={firm.status} />
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm text-muted-foreground">
            {statusNote(firm.status, individual, REGULATOR_SHORT[firm.regulator])}
            {manages && firm.status !== "approved" ? (
              <Link
                href={firm.status === "draft" ? "/portal/onboarding" : "/portal/waiting"}
                className={buttonVariants({ className: "h-11 w-fit" })}
              >
                {firm.status === "draft" ? "Continue set-up" : "See the review"}{" "}
                <ArrowRight aria-hidden />
              </Link>
            ) : null}
          </CardContent>
        </Card>

        {me.lawyer ? (
          <Card>
            <CardHeader>
              <CardDescription>Your lawyer details</CardDescription>
              <CardTitle className="flex flex-wrap items-center gap-2">
                Regulator check <LawyerStatusBadge status={me.lawyer.status} />
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm text-muted-foreground">
              {me.lawyer.status === "pending"
                ? "We check your name and number against the regulator's register."
                : "Keep your practising certificate in date under Settings."}
              <Link
                href="/portal/settings"
                className={buttonVariants({ variant: "outline", className: "h-11 w-fit" })}
              >
                Open settings <ArrowRight aria-hidden />
              </Link>
            </CardContent>
          </Card>
        ) : null}

        {manages && firm.accountType !== "individual" ? (
          <Card>
            <CardHeader>
              <CardDescription>Team</CardDescription>
              <CardTitle>Invite your lawyers</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm text-muted-foreground">
              Each lawyer gets an email link, sets a password and uploads their practising
              certificate.
              <Link href="/portal/team" className={buttonVariants({ className: "h-10 w-fit" })}>
                Open team <ArrowRight aria-hidden />
              </Link>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
