"use client";

import { RegisterLink, regulatorName } from "@/components/register-link";
import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Eye } from "lucide-react";
import {
  type AdminFirmDto,
  CHECKERS,
  ONBOARDING_STEPS,
  PLATFORM_ROLES,
  ROLE_LABELS,
  type Role,
} from "@gal/shared";
import { api, asApiError } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { type AdminAction, ActionDialog, Facts } from "@/components/action-dialog";
import { LawyerRowLink, LinkedNotice } from "@/components/admin-rows";
import { Checklist } from "@/components/checklist";
import { PageHeader, useMe } from "@/components/app-shell";
import { DocumentRow } from "@/components/documents";
import { ErrorState, LoadingBlock } from "@/components/states";
import { DoneBadge, FirmStatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const STEP_LABELS = {
  lawyer: "Lawyer details",
  profile: "Profile",
  offices: "Offices and areas",
  insurance: "Insurance",
  legal: "Firm terms and DPA",
  card: "Card on file",
  payouts: "Stripe payouts",
} as const;

function actionsFor(
  firm: AdminFirmDto,
  ready: boolean,
): { label: string; primary?: boolean; action: AdminAction }[] {
  const post = (path: string, json?: unknown) =>
    api(`/admin/firms/${firm.id}/${path}`, { method: "POST", json });
  const reject = {
    label: "Reject",
    action: {
      title: `Reject ${firm.name}?`,
      description: "The firm is emailed the reason and can fix it and send again.",
      confirmLabel: "Reject",
      destructive: true,
      reason: true,
      done: "Firm rejected.",
      run: ({ reason }: { reason: string }) => post("reject", { reason }),
    },
  };
  if (firm.status === "pending") {
    if (!ready) return [reject];
    return [
      reject,
      {
        label: "Approve",
        primary: true,
        action: {
          title: `Approve ${firm.name}?`,
          description:
            "Every check is done. The firm is verified and told by email. Its insurance document is accepted with it.",
          confirmLabel: "Approve",
          done: "Firm approved.",
          run: () => post("approve", {}),
        },
      },
    ];
  }
  if (firm.status === "approved") {
    return [
      {
        label: "Suspend",
        action: {
          title: `Suspend ${firm.name}?`,
          description:
            "The firm is hidden, its lawyers cannot go online and it takes no new bookings. Existing bookings stay.",
          confirmLabel: "Suspend",
          destructive: true,
          reason: true,
          done: "Firm suspended.",
          run: ({ reason }) => post("suspend", { reason }),
        },
      },
    ];
  }
  if (firm.status === "suspended") {
    return [
      {
        label: "Lift suspension",
        primary: true,
        action: {
          title: `Lift the suspension on ${firm.name}?`,
          description: "The firm is live again and told by email.",
          confirmLabel: "Lift suspension",
          done: "Suspension lifted.",
          run: () => post("unsuspend"),
        },
      },
    ];
  }
  return [];
}

export default function FirmDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const me = useMe();
  const firm = useApi<AdminFirmDto>(`/admin/firms/${id}`);
  const [action, setAction] = useState<AdminAction>();
  const [viewError, setViewError] = useState<string>();
  const data = firm.data;

  if (firm.error) return <ErrorState error={firm.error} onRetry={firm.reload} />;
  if (!data) return <LoadingBlock />;
  // PRD 5.13: nobody checks, acts on or views the portal of their own linked firm.
  const linked = me.staff?.linkedFirm?.id === data.id;
  const checker = (CHECKERS as readonly Role[]).includes(me.role) && !linked;
  const missing = data.checklist.needed.filter(
    (kind) => !data.checklist.done.some((check) => check.kind === kind),
  );
  const actions = checker ? actionsFor(data, missing.length === 0) : [];
  const canView = (PLATFORM_ROLES as readonly Role[]).includes(me.role) && !linked;

  return (
    <>
      <PageHeader
        title={data.name}
        action={
          <div className="flex flex-wrap gap-2">
            {canView ? (
              <Button
                size="touch"
                variant="outline"
                onClick={async () => {
                  setViewError(undefined);
                  try {
                    await api(`/admin/impersonate/${data.id}`, { method: "POST" });
                    router.push("/portal");
                  } catch (e) {
                    setViewError(asApiError(e).message);
                  }
                }}
              >
                <Eye aria-hidden />
                View portal
              </Button>
            ) : null}
            {actions.map((item) => (
              <Button
                key={item.label}
                size="touch"
                variant={item.primary ? "default" : "outline"}
                onClick={() => setAction(item.action)}
              >
                {item.label}
              </Button>
            ))}
          </div>
        }
      >
        <span className="inline-flex flex-wrap items-center gap-2">
          <FirmStatusBadge status={data.status} />{" "}
          {data.accountType === "individual" ? "Individual lawyer · " : ""}
          {regulatorName(data.register.regulator, data.register.iaaLevel)} {data.register.number} ·
          joined {formatDate(data.createdAt)}
        </span>
      </PageHeader>

      {linked ? <LinkedNotice /> : null}
      <div className="grid gap-6">
        {viewError ? (
          <p role="alert" className="text-sm text-destructive">
            {viewError}
          </p>
        ) : null}
        {data.rejectionReason || data.suspendedReason ? (
          <p className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm">
            <span className="font-medium text-destructive">
              {data.suspendedReason ? "Suspended" : "Rejected"}:
            </span>{" "}
            {data.suspendedReason ?? data.rejectionReason}
          </p>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>Register</CardTitle>
            <CardDescription>
              Confirm the {data.accountType === "individual" ? "lawyer" : "firm"} through the
              contact details on the register, never the ones the applicant typed.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <RegisterLink register={data.register} className="text-sm" />
            {data.sra ? (
              <Facts
                items={[
                  ["Name on register", data.sra.name],
                  [
                    "Authorised",
                    <span
                      key="a"
                      className={data.sra.authorised ? "text-ok" : "font-medium text-destructive"}
                    >
                      {data.sra.authorised ? "Yes" : "No"}
                    </span>,
                  ],
                  ["Looked up", formatDateTime(data.sra.checkedAt)],
                  ...data.sra.offices.map((office, index): [string, React.ReactNode] => [
                    `Register office ${index + 1}`,
                    <span key={index}>
                      {office.address}, {office.postcode}
                      <br />
                      {office.phone} · {office.email}
                    </span>,
                  ]),
                  ...(data.recheckDueOn
                    ? ([["Next re-check", formatDate(data.recheckDueOn)]] as [string, string][])
                    : []),
                ]}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                There is no automatic look-up for this register. Check the entry by hand.
              </p>
            )}
          </CardContent>
        </Card>

        {data.status === "draft" || data.status === "pending" || data.checklist.done.length ? (
          <Checklist
            checklist={data.checklist}
            base={`/admin/firms/${data.id}`}
            canAct={checker && (data.status === "draft" || data.status === "pending")}
            identity={data.identity}
            videoCheck={data.videoCheck}
            onChanged={firm.reload}
          />
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>Set-up</CardTitle>
            <CardDescription>
              {data.submittedAt
                ? `Sent for review ${formatDateTime(data.submittedAt)}`
                : "Not sent for review yet"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2 text-sm sm:grid-cols-2">
              {ONBOARDING_STEPS.filter(
                (step) => step !== "lawyer" || data.accountType === "individual",
              ).map((step) => (
                <li key={step} className="flex items-center justify-between gap-3">
                  {STEP_LABELS[step]} <DoneBadge done={data.steps[step]} />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Profile</CardTitle>
            <CardDescription>What the applicant typed.</CardDescription>
          </CardHeader>
          <CardContent>
            <Facts
              items={[
                ["About", data.about],
                ["Phone", data.phone],
                ["Website", data.website],
                ["VAT note", data.vatNote],
                ["Languages", data.languages.join(", ")],
                ["Areas of law", data.areas.join(", ")],
                ...data.offices.map((office, index): [string, React.ReactNode] => [
                  `Office ${index + 1}`,
                  [office.line1, office.line2, office.town, office.postcode]
                    .filter(Boolean)
                    .join(", "),
                ]),
              ]}
            />
          </CardContent>
        </Card>

        <section>
          <h2 className="mb-2 text-sm font-medium text-muted-foreground">
            Documents ({data.documents.length})
          </h2>
          {data.documents.length === 0 ? (
            <p className="text-sm text-muted-foreground">None uploaded.</p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {data.documents.map((document) => (
                <DocumentRow key={document.id} document={document} />
              ))}
            </ul>
          )}
        </section>

        <section>
          <h2 className="mb-2 text-sm font-medium text-muted-foreground">
            Lawyers ({data.lawyers.length})
          </h2>
          {data.lawyers.length === 0 ? (
            <p className="text-sm text-muted-foreground">No lawyers have joined yet.</p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {data.lawyers.map((lawyer) => (
                <LawyerRowLink key={lawyer.id} lawyer={lawyer} />
              ))}
            </ul>
          )}
        </section>

        <section>
          <h2 className="mb-2 text-sm font-medium text-muted-foreground">
            Members ({data.members.length})
          </h2>
          <ul className="divide-y rounded-xl border bg-card">
            {data.members.map((member) => (
              <li key={member.id} className="px-4 py-3 text-sm">
                <span className="font-medium">{member.name}</span>{" "}
                <span className="text-muted-foreground">
                  · {ROLE_LABELS[member.role]} · {member.email}
                  {member.removed ? " · removed" : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <ActionDialog action={action} onClose={() => setAction(undefined)} onDone={firm.reload} />
    </>
  );
}
