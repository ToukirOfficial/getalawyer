"use client";

import { RegisterLink } from "@/components/register-link";
import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { type AdminLawyerDto, CHECKERS, REGULATOR_LABELS, type Role } from "@gal/shared";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { type AdminAction, ActionDialog, Facts } from "@/components/action-dialog";
import { LinkedNotice } from "@/components/admin-rows";
import { Checklist } from "@/components/checklist";
import { PageHeader, useMe } from "@/components/app-shell";
import { DocumentRow } from "@/components/documents";
import { ErrorState, LoadingBlock } from "@/components/states";
import { FirmStatusBadge, LawyerStatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

function actionsFor(
  lawyer: AdminLawyerDto,
  ready: boolean,
): { label: string; primary?: boolean; action: AdminAction }[] {
  const post = (path: string, json?: unknown) =>
    api(`/admin/lawyers/${lawyer.id}/${path}`, { method: "POST", json });
  if (lawyer.status === "pending") {
    const reject = {
      label: "Reject",
      action: {
        title: `Reject ${lawyer.name}?`,
        description: "The lawyer and the firm are emailed the reason.",
        confirmLabel: "Reject",
        destructive: true,
        reason: true,
        done: "Lawyer rejected.",
        run: ({ reason }: { reason: string }) => post("reject", { reason }),
      },
    };
    if (!ready) return [reject];
    return [
      reject,
      {
        label: "Approve",
        primary: true,
        action: {
          title: `Approve ${lawyer.name}?`,
          description: "Every check is done. Their practising certificate is accepted with them.",
          confirmLabel: "Approve",
          done: "Lawyer approved.",
          run: () => post("approve"),
        },
      },
    ];
  }
  if (lawyer.status === "approved") {
    return [
      {
        label: "Suspend",
        action: {
          title: `Suspend ${lawyer.name}?`,
          description: "They are hidden, cannot go online and take no new bookings.",
          confirmLabel: "Suspend",
          destructive: true,
          reason: true,
          done: "Lawyer suspended.",
          run: ({ reason }) => post("suspend", { reason }),
        },
      },
    ];
  }
  if (lawyer.status === "suspended") {
    return [
      {
        label: "Lift suspension",
        primary: true,
        action: {
          title: `Lift the suspension on ${lawyer.name}?`,
          description: "They can take calls and bookings again.",
          confirmLabel: "Lift suspension",
          done: "Suspension lifted.",
          run: () => post("unsuspend"),
        },
      },
    ];
  }
  return [];
}

export default function LawyerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const lawyer = useApi<AdminLawyerDto>(`/admin/lawyers/${id}`);
  const [action, setAction] = useState<AdminAction>();
  const data = lawyer.data;

  if (lawyer.error) return <ErrorState error={lawyer.error} onRetry={lawyer.reload} />;
  if (!data) return <LoadingBlock />;
  const linked = me.staff?.linkedFirm?.id === data.firm.id;
  const canCheck = (CHECKERS as readonly Role[]).includes(me.role) && !linked;
  const checklist = data.checklist;
  const ready =
    !checklist ||
    checklist.needed.every((kind) => checklist.done.some((check) => check.kind === kind));
  const actions = canCheck ? actionsFor(data, ready) : [];

  return (
    <>
      <PageHeader
        title={data.name}
        action={
          <div className="flex flex-wrap gap-2">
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
          <LawyerStatusBadge status={data.status} /> joined {formatDate(data.createdAt)}
        </span>
      </PageHeader>

      {linked ? <LinkedNotice /> : null}
      <div className="grid gap-6">
        {data.rejectionReason ? (
          <p className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm">
            <span className="font-medium text-destructive">Reason given:</span>{" "}
            {data.rejectionReason}
          </p>
        ) : null}
        <Card>
          <CardHeader>
            <CardTitle>Regulator check</CardTitle>
            <CardDescription>
              Check the name and number against the regulator&apos;s public register.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="flex flex-wrap items-start gap-4">
              {data.photoFileId ? (
                // eslint-disable-next-line @next/next/no-img-element -- served by the API
                <img
                  src={`/api/public/files/${data.photoFileId}`}
                  alt={`Photo of ${data.name}`}
                  className="size-20 shrink-0 rounded-xl border object-cover"
                />
              ) : null}
              <div className="min-w-0 flex-1">
                <Facts
                  items={[
                    ["Name", data.name],
                    ["Email", data.email],
                    ["Regulator", REGULATOR_LABELS[data.regulator]],
                    ["Number", data.regulatorNumber],
                    ...(data.regulator === "bsb"
                      ? [["Public Access", data.publicAccess ? "Yes" : "No"] as [string, string]]
                      : []),
                    ...(data.regulator === "cilex"
                      ? [
                          [
                            "Immigration work",
                            data.immigrationAuthorised
                              ? "Authorised by our team"
                              : "Not authorised",
                          ] as [string, string],
                        ]
                      : []),
                    [
                      "Works for the firm",
                      data.worksForUsAt
                        ? `Confirmed ${formatDate(data.worksForUsAt)}`
                        : "Not yet confirmed by the owner",
                    ],
                    ...(data.recheckDueOn
                      ? ([["Next re-check", formatDate(data.recheckDueOn)]] as [string, string][])
                      : []),
                    ["Areas of law", data.areas.join(", ")],
                    ["Languages", data.languages.join(", ")],
                    [
                      "Firm",
                      <span key="f" className="inline-flex flex-wrap items-center gap-2">
                        <Link
                          href={`/admin/firms/${data.firm.id}`}
                          className="inline-flex min-h-11 items-center text-primary underline underline-offset-4"
                        >
                          {data.firm.name}
                        </Link>
                        <FirmStatusBadge status={data.firm.status} />
                      </span>,
                    ],
                  ]}
                />
              </div>
            </div>
            <RegisterLink register={data.register} className="text-sm" />
            {data.sraLookup ? (
              <p
                className={
                  data.sraLookup.found && data.sraLookup.practising
                    ? "rounded-lg bg-muted px-3 py-2 text-sm"
                    : "rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn"
                }
              >
                {data.sraLookup.found
                  ? `SRA register: ${data.sraLookup.name ?? "name not given"}, ${
                      data.sraLookup.practising ? "practising" : "not practising"
                    }${data.sraLookup.freelance ? ", freelance" : ""}.`
                  : "Not found on the SRA register."}{" "}
                Looked up {formatDate(data.sraLookup.checkedAt)}.
              </p>
            ) : null}
            {data.regulator === "cilex" && canCheck ? (
              <Button
                size="touch"
                variant="outline"
                className="w-fit"
                onClick={() =>
                  setAction({
                    title: data.immigrationAuthorised
                      ? `Stop ${data.name} doing immigration work?`
                      : `Authorise ${data.name} for immigration work?`,
                    description: data.immigrationAuthorised
                      ? "They are taken off immigration services at their next change."
                      : "CILEx lawyers need CILEx immigration authorisation. Check it on the CILEx register first.",
                    confirmLabel: data.immigrationAuthorised ? "Remove" : "Authorise",
                    destructive: data.immigrationAuthorised,
                    tick: data.immigrationAuthorised
                      ? undefined
                      : "I checked their immigration authorisation on the CILEx register.",
                    done: "Saved.",
                    run: () =>
                      api(`/admin/lawyers/${data.id}/immigration`, {
                        method: "POST",
                        json: { authorised: !data.immigrationAuthorised },
                      }),
                  })
                }
              >
                {data.immigrationAuthorised
                  ? "Remove immigration authorisation"
                  : "Authorise for immigration work"}
              </Button>
            ) : null}
          </CardContent>
        </Card>
        {checklist && (data.status === "pending" || checklist.done.length) ? (
          <Checklist
            checklist={checklist}
            base={`/admin/lawyers/${data.id}`}
            canAct={canCheck && data.status === "pending"}
            onChanged={lawyer.reload}
          />
        ) : null}
        <section>
          <h2 className="mb-2 text-sm font-medium text-muted-foreground">
            Practising certificates ({data.documents.length})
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
      </div>
      <ActionDialog action={action} onClose={() => setAction(undefined)} onDone={lawyer.reload} />
    </>
  );
}
