"use client";

import { REGULATOR_SHORT } from "@gal/shared";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { AdminDashboardDto, AuditLogDto, Page, VerificationQueueDto } from "@gal/shared";
import { formatDate, formatDateTime, formatPounds } from "@/lib/format";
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
  note: React.ReactNode;
  href: string;
  value: number | string;
}) {
  return (
    <Link
      href={href}
      className="card-premium group grid content-start gap-2 rounded-[1.25rem] p-5 outline-none focus-visible:ring-4 focus-visible:ring-ring/30 motion-safe:hover:-translate-y-0.5 sm:p-6"
    >
      <span className="flex items-start gap-2 text-[0.8125rem] font-medium text-muted-foreground">
        <span className="mt-[0.5em] size-1.5 shrink-0 rounded-full bg-brand" aria-hidden />
        {label}
      </span>
      <span className="heading text-4xl break-words tabular-nums sm:text-5xl">{value}</span>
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
    <section className="flex flex-col overflow-hidden panel">
      <div className="flex items-center justify-between gap-3 border-b px-5 py-3">
        <h2 className="text-[0.9375rem] font-semibold">{title}</h2>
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

/** Action names that do not read well on their own. */
const ACTION_LABELS: Record<string, string> = {
  "invoice.create": "Invoice made",
  "booking.refund": "Booking refunded",
  "dispute.open": "Dispute opened",
  "dispute.status": "Dispute status changed",
  "firm.sra_changed": "Firm regulator number changed",
  "firm.view_started": "Read-only firm view opened",
  "firm.view_ended": "Read-only firm view closed",
};

/** "firm.approved" → "Firm approved". */
const actionLabel = (action: string): string => {
  const known = ACTION_LABELS[action];
  if (known) return known;
  const text = action.replaceAll(/[._]/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** "Good morning" and so on, by the hour in London. */
const greeting = (): string => {
  const hour = Number(
    new Date().toLocaleString("en-GB", {
      hour: "numeric",
      hour12: false,
      timeZone: "Europe/London",
    }),
  );
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
};

const plural = (count: number, word: string, many = `${word}s`): string =>
  `${count} ${count === 1 ? word : many}`;

const statGrid = "grid grid-cols-2 gap-3 xl:grid-cols-4 sm:gap-4";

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

  const {
    waiting,
    firms,
    lawyers,
    live,
    today,
    disputes,
    appealsPending,
    month,
    autoSuspended,
    rechecks,
  } = stats.data;
  const waitingTotal = waiting.firms + waiting.lawyers + waiting.documents;
  const waitingRows = [
    ...queue.data.firms.map((firm) => ({
      key: firm.id,
      href: `/admin/firms/${firm.id}`,
      name: firm.name,
      kind: firm.accountType === "individual" ? "Individual" : "Firm",
      detail: `${REGULATOR_SHORT[firm.regulator]} ${firm.regulatorNumber}${firm.submittedAt ? `, sent ${formatDate(firm.submittedAt)}` : ""}`,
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
      <PageHeader title={`${greeting()},`} accent={me.name.split(" ")[0] ?? me.name}>
        {waitingTotal === 0
          ? `Nothing is waiting for a check, ${me.name.split(" ")[0]}.`
          : `${waitingTotal} ${waitingTotal === 1 ? "thing is" : "things are"} waiting for a check.`}
      </PageHeader>

      {autoSuspended > 0 ? (
        <p
          role="status"
          className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warn/40 bg-warn-soft px-5 py-3.5 text-sm"
        >
          <span>
            The nightly check has suspended{" "}
            {plural(autoSuspended, "firm or lawyer", "firms or lawyers")} for an expired document or
            the SRA register. They come back once a new document is approved.
          </span>
          <Link
            href="/admin/firms?status=suspended"
            className="font-medium text-primary underline underline-offset-4"
          >
            See suspended firms
          </Link>
        </p>
      ) : null}

      {rechecks.open > 0 ? (
        <p
          role="status"
          className={`mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-3.5 text-sm ${
            rechecks.overdue > 0
              ? "border-destructive/40 bg-destructive/5"
              : "border-warn/40 bg-warn-soft"
          }`}
        >
          <span>
            {plural(rechecks.open, "register re-check is", "register re-checks are")} due.
            {rechecks.overdue > 0 ? (
              <span className="font-medium text-destructive">
                {" "}
                {rechecks.overdue} {rechecks.overdue === 1 ? "is" : "are"} more than 14 days late.
              </span>
            ) : null}
          </span>
          <Link
            href="/admin/rechecks"
            className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4"
          >
            Open re-checks
          </Link>
        </p>
      ) : null}

      <h2 className="mb-3 text-sm font-semibold text-muted-foreground">Today</h2>
      <div className={statGrid}>
        <Stat
          label="Live now"
          value={live.calls}
          href="/admin/bookings"
          note={
            live.requests > 0
              ? `${plural(live.calls, "call")}, ${plural(live.requests, "request")} waiting`
              : live.calls === 1
                ? "Call in progress"
                : "Calls in progress"
          }
        />
        <Stat
          label="Appointments today"
          value={today.bookings}
          href="/admin/bookings"
          note={today.upcoming > 0 ? `${today.upcoming} still to come` : "None still to come"}
        />
        <Stat
          label="Open disputes"
          value={disputes.open}
          href="/admin/disputes"
          note={
            disputes.overdue > 0 ? (
              <span className="font-medium text-destructive">
                {disputes.overdue} waiting over 24 hours for a first answer
              </span>
            ) : disputes.open > 0 ? (
              "All answered within 24 hours"
            ) : (
              "Nothing to sort out"
            )
          }
        />
        <Stat
          label="Fee appeals"
          value={appealsPending}
          href="/admin/appeals"
          note={appealsPending > 0 ? "Waiting for a decision" : "None waiting"}
        />
      </div>

      <h2 className="mt-8 mb-3 text-sm font-semibold text-muted-foreground">Platform</h2>
      <div className={statGrid}>
        <Stat
          label="Waiting for a check"
          value={waitingTotal}
          href="/admin/verification"
          note={
            waitingTotal === 0
              ? "The queue is clear"
              : (
                  [
                    [waiting.firms, "firm"],
                    [waiting.lawyers, "lawyer"],
                    [waiting.documents, "document"],
                  ] as const
                )
                  .filter(([count]) => count > 0)
                  .map(([count, word]) => plural(count, word))
                  .join(", ")
          }
        />
        <Stat
          label="Our fees this month"
          value={formatPounds(month.feesPence)}
          href="/admin/invoices"
          note={`Clients paid ${formatPounds(month.paymentsPence)}`}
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
