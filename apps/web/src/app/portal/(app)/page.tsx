"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { type FirmStatus, FIRM_MANAGERS, ROLE_LABELS } from "@gal/shared";
import { PageHeader, useMe } from "@/components/app-shell";
import { MonthStats } from "@/components/firm-billing";
import { OnlineSwitch } from "@/components/lawyer-live";
import { FirmStatusBadge, LawyerStatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const FIRM_NOTE: Record<FirmStatus, string> = {
  draft:
    "Finish the five set-up steps and send the firm for review. We confirm every firm with the contact details on the SRA register before it goes live.",
  pending: "We are confirming your firm with the contact details on the SRA register.",
  approved: "Your firm is verified.",
  rejected: "Your firm was not approved yet. See the reason, fix it and send it again.",
  suspended: "Your firm is suspended: it is hidden and cannot take new bookings.",
};

export default function PortalHome() {
  const me = useMe();
  const firm = me.firm;
  if (!firm) return null;
  const manages = (FIRM_MANAGERS as readonly string[]).includes(me.role);

  return (
    <>
      <PageHeader title={`Hello, ${me.name.split(" ")[0]}`}>
        {firm.name} · {ROLE_LABELS[me.role]}
      </PageHeader>
      {manages && firm.status === "approved" ? <MonthStats /> : null}
      <div className="grid gap-4 md:grid-cols-2">
        {me.lawyer ? <OnlineSwitch /> : null}
        <Card>
          <CardHeader>
            <CardDescription>Firm</CardDescription>
            <CardTitle className="flex flex-wrap items-center gap-2">
              {firm.name} <FirmStatusBadge status={firm.status} />
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm text-muted-foreground">
            {FIRM_NOTE[firm.status]}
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
