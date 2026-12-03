"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { AdminDashboardDto, AuditLogDto, Page, VerificationQueueDto } from "@gal/shared";
import { formatDate, formatDateTime } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { PageHeader, useMe } from "@/components/app-shell";
import { ErrorState, LoadingBlock } from "@/components/states";
import { Pill } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";

function Stat({
  label,
  value,
  note,
  href,
}: {
  label: string;
  value: number;
  note: React.ReactNode;
  href: string;
}) {
  return (
    <Link
      href={href}
      className="group grid gap-1.5 p-5 outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted/60"
    >
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="font-heading text-3xl font-semibold tracking-tight tabular-nums">
        {value}
      </span>
      <span className="text-sm text-muted-foreground">{note}</span>
    </Link>
  );
}

function Panel({
  title,
  href,
  linkLabel,
  children,
}: {
  title: string;
  href: string;
  linkLabel: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col overflow-hidden rounded-xl border bg-card">
      <div className="flex items-center justify-between gap-3 border-b bg-muted/50 px-4 py-2.5">
        <h2 className="text-sm font-semibold">{title}</h2>
        <Link
          href={href}
          className={buttonVariants({ variant: "ghost", className: "h-9 px-2.5 text-sm" })}
        >
          {linkLabel}
        </Link>
      </div>
      {children}
    </section>
  );
}

const rowClass =
  "flex min-h-14 items-center gap-3 px-4 py-2.5 outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted/60";

/** "firm.approved" → "Firm approved". */
const actionLabel = (action: string): string => {
  const text = action.replaceAll(/[._]/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? "" : "s"}`;

export default function AdminHome() {
  const me = useMe();
  const stats = useApi<AdminDashboardDto>("/admin/dashboard");
  const queue = useApi<VerificationQueueDto>("/admin/verification");
  const audit = useApi<Page<AuditLogDto>>("/admin/audit?page=1");
  const error = stats.error ?? queue.error ?? audit.error;

  if (error) {
    return (
      <ErrorState
        error={error}
        onRetry={() => {
          stats.reload();
          queue.reload();
          audit.reload();
        }}
      />
    );
  }
  if (!stats.data || !queue.data || !audit.data) return <LoadingBlock rows={6} />;

  const { waiting, firms, lawyers, messagesToday } = stats.data;
  const waitingTotal = waiting.firms + waiting.lawyers + waiting.documents;
  const waitingRows = [
    ...queue.data.firms.map((firm) => ({
      key: firm.id,
      href: `/admin/firms/${firm.id}`,
      name: firm.name,
      kind: "Firm",
      detail: `SRA ${firm.sraNumber}${firm.submittedAt ? `, sent ${formatDate(firm.submittedAt)}` : ""}`,
    })),
    ...queue.data.lawyers.map((lawyer) => ({
      key: lawyer.id,
      href: `/admin/lawyers/${lawyer.id}`,
      name: lawyer.name,
      kind: "Lawyer",
      detail: lawyer.firm.name,
    })),
    ...queue.data.documents.map((document) => ({
      key: document.id,
      href: `/admin/firms/${document.firm.id}`,
      name: document.firm.name,
      kind: "Document",
      detail: "New document to check",
    })),
  ];

  return (
    <>
      <PageHeader title="Dashboard">
        {waitingTotal === 0
          ? `Nothing is waiting for a check, ${me.name.split(" ")[0]}.`
          : `${waitingTotal} ${waitingTotal === 1 ? "thing is" : "things are"} waiting for a check.`}
      </PageHeader>

      <div className="grid divide-y overflow-hidden rounded-xl border bg-card sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4 [&>*:nth-child(n+3)]:sm:border-t xl:[&>*:nth-child(n+3)]:border-t-0">
        <Stat
          label="Waiting for a check"
          value={waitingTotal}
          href="/admin/verification"
          note={
            waitingTotal === 0
              ? "The queue is clear"
              : [
                  plural(waiting.firms, "firm"),
                  plural(waiting.lawyers, "lawyer"),
                  plural(waiting.documents, "document"),
                ].join(", ")
          }
        />
        <Stat
          label="Approved firms"
          value={firms.approved}
          href="/admin/firms"
          note={
            firms.suspended > 0
              ? `${firms.settingUp} setting up, ${firms.suspended} suspended`
              : `${firms.settingUp} still setting up`
          }
        />
        <Stat
          label="Approved lawyers"
          value={lawyers.approved}
          href="/admin/lawyers"
          note="Across all approved firms"
        />
        <Stat
          label="Emails and texts"
          value={messagesToday}
          href="/admin/messages"
          note="Written in the last 24 hours"
        />
      </div>

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-2">
        <Panel title="Waiting for a check" href="/admin/verification" linkLabel="Open the queue">
          {waitingRows.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              New firms appear here when their owner sends them for review.
            </p>
          ) : (
            <ul className="divide-y">
              {waitingRows.slice(0, 6).map((row) => (
                <li key={row.key}>
                  <Link href={row.href} className={rowClass}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{row.name}</span>
                      <span className="block truncate text-sm text-muted-foreground">
                        {row.detail}
                      </span>
                    </span>
                    <Pill label={row.kind} tone="waiting" />
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Latest activity" href="/admin/audit" linkLabel="Open the audit log">
          {audit.data.items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              Approvals, suspensions and setting changes are listed here.
            </p>
          ) : (
            <ul className="divide-y">
              {audit.data.items.slice(0, 6).map((entry) => (
                <li key={entry.id} className="flex min-h-14 items-center gap-3 px-4 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{actionLabel(entry.action)}</span>
                    <span className="block truncate text-sm text-muted-foreground">
                      {entry.actor}
                      {entry.firm ? `, ${entry.firm}` : ""}
                    </span>
                  </span>
                  <time
                    dateTime={entry.at}
                    className="shrink-0 text-sm whitespace-nowrap text-muted-foreground tabular-nums"
                  >
                    {formatDateTime(entry.at)}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
