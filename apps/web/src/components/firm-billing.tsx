"use client";

import { useState } from "react";
import { Download, FileText } from "lucide-react";
import {
  BOOKING_SOURCE_LABELS,
  FIRM_MANAGERS,
  type FirmDashboardDto,
  type FirmInvoicesDto,
  INVOICE_STATUS_LABELS,
  type InvoiceDto,
  type InvoiceStatus,
} from "@gal/shared";
import { formatDate, formatPounds, ukDay } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { useMe } from "./app-shell";
import { EmptyState, ErrorState, LoadingBlock } from "./states";
import { Pill } from "./status-badge";
import { buttonVariants } from "./ui/button";
import { Input } from "./ui/input";

const INVOICE_TONE: Record<InvoiceStatus, "good" | "waiting" | "bad"> = {
  paid: "good",
  due: "waiting",
  unpaid: "bad",
};

export const monthLabel = (period: string): string =>
  new Date(`${period}-01T12:00:00Z`).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

export const InvoiceStatusPill = ({ status }: { status: InvoiceStatus }) => (
  <Pill label={INVOICE_STATUS_LABELS[status]} tone={INVOICE_TONE[status]} />
);

/** What the invoice is waiting for, in plain words. */
export function invoiceNote(invoice: InvoiceDto): string {
  if (invoice.status === "paid")
    return `Paid on ${formatDate(invoice.paidAt ?? invoice.createdAt)}`;
  if (invoice.status === "unpaid") {
    return `Not paid after ${invoice.attempts} tries. ${invoice.lastError ?? ""}`.trim();
  }
  if (invoice.attempts === 0) return "We will charge the card on file shortly.";
  return `The card charge did not go through. ${invoice.lastError ?? ""} ${
    invoice.nextAttemptAt ? `Next try on ${formatDate(invoice.nextAttemptAt)}.` : ""
  }`.trim();
}

export function InvoiceLines({ invoice }: { invoice: InvoiceDto }) {
  return (
    <details className="mt-2 text-sm">
      <summary className="inline-flex min-h-9 cursor-pointer items-center rounded-md px-1 text-muted-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
        {invoice.lines.length} {invoice.lines.length === 1 ? "line" : "lines"}
      </summary>
      <ul className="mt-1 divide-y rounded-lg border">
        {invoice.lines.map((line, index) => (
          <li key={index} className="flex items-baseline justify-between gap-4 px-3 py-2">
            <span className="min-w-0">
              {line.description}
              {line.bookingReference ? (
                <span className="block text-xs text-muted-foreground tabular-nums">
                  {line.bookingReference}
                </span>
              ) : null}
            </span>
            <span className="shrink-0 font-medium tabular-nums">
              {line.amountPence < 0
                ? `-${formatPounds(-line.amountPence)}`
                : formatPounds(line.amountPence)}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** P-28: the firm's monthly invoices, with the PDF and whether each is paid. Owner only. */
export function InvoicesPanel() {
  const state = useApi<FirmInvoicesDto>("/portal/invoices");
  if (state.error) return <ErrorState error={state.error} onRetry={state.reload} />;
  if (!state.data) return <LoadingBlock rows={3} />;
  const { invoices, hidden, comingPence } = state.data;

  return (
    <section className="mt-8 max-w-3xl">
      <h2 className="font-sans text-lg font-semibold">Invoices</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        One invoice on the 1st of each month, for fees that could not come out of a client&apos;s
        card payment. We charge the card above.
        {comingPence > 0 ? ` So far ${formatPounds(comingPence)} is on the next invoice.` : ""}
      </p>
      {hidden ? (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Your firm is hidden from the Get A Lawyer search because an invoice is unpaid. Your own
          booking link still works. Change the card above, then email us and we will try the payment
          again.
        </p>
      ) : null}
      {invoices.length === 0 ? (
        <div className="mt-4">
          <EmptyState title="No invoices yet">
            You get one only in a month where a fee was owed outside a card payment.
          </EmptyState>
        </div>
      ) : (
        <ul className="mt-4 divide-y overflow-hidden rounded-xl border bg-card">
          {invoices.map((invoice) => (
            <li key={invoice.id} className="px-4 py-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-medium">{monthLabel(invoice.period)}</p>
                  <p className="text-sm text-muted-foreground tabular-nums">{invoice.number}</p>
                </div>
                <span className="font-medium tabular-nums">{formatPounds(invoice.totalPence)}</span>
                <InvoiceStatusPill status={invoice.status} />
                {invoice.pdfReady ? (
                  <a
                    href={`/api/portal/invoices/${invoice.id}/pdf`}
                    target="_blank"
                    rel="noreferrer"
                    className={buttonVariants({ variant: "outline", className: "h-10" })}
                  >
                    <FileText aria-hidden /> PDF
                    <span className="sr-only">for {monthLabel(invoice.period)}</span>
                  </a>
                ) : null}
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{invoiceNote(invoice)}</p>
              <InvoiceLines invoice={invoice} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{value}</dd>
      {note ? <p className="mt-1 text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}

/** P-27: this month for the firm's owner and admin. */
export function MonthStats() {
  const state = useApi<FirmDashboardDto>("/portal/dashboard");
  if (state.error) return <ErrorState error={state.error} onRetry={state.reload} />;
  if (!state.data) return <LoadingBlock rows={3} />;
  const data = state.data;
  const most = Math.max(1, ...data.days.map((day) => day.bookings));
  const today = ukDay(new Date());

  return (
    <section className="mb-6" aria-labelledby="month-heading">
      <h2 id="month-heading" className="mb-3 font-sans text-lg font-semibold">
        {monthLabel(data.month)}
      </h2>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Appointments" value={String(data.bookings)} note="Cancelled ones left out" />
        <Stat label="Paid by clients" value={formatPounds(data.incomePence)} note="After refunds" />
        <Stat label="New clients" value={String(data.newClients)} />
        <Stat
          label="Get A Lawyer fees"
          value={formatPounds(data.feesPence)}
          note="Owed only if the appointment goes ahead"
        />
      </dl>
      <div className="mt-3 grid gap-3 lg:grid-cols-[2fr_1fr]">
        <div className="rounded-xl border bg-card p-4">
          <h3 className="font-sans text-sm font-medium text-muted-foreground">
            Appointments by day
          </h3>
          {data.bookings === 0 ? (
            <p className="mt-6 mb-4 text-sm text-muted-foreground">
              Nothing booked for this month yet.
            </p>
          ) : (
            <>
              <ol
                className="mt-4 flex h-28 items-end gap-px sm:gap-1"
                aria-label={`Appointments on each day of ${monthLabel(data.month)}`}
              >
                {data.days.map((day) => (
                  <li
                    key={day.date}
                    className="group relative flex h-full min-w-0 flex-1 items-end"
                    title={`${formatDate(`${day.date}T12:00:00Z`)}: ${day.bookings}`}
                  >
                    <span className="sr-only">
                      {formatDate(`${day.date}T12:00:00Z`)}: {day.bookings}
                    </span>
                    <span
                      aria-hidden
                      className={
                        day.bookings === 0
                          ? "h-px w-full bg-border"
                          : day.date === today
                            ? "w-full rounded-t-sm bg-primary"
                            : "w-full rounded-t-sm bg-primary/55"
                      }
                      style={
                        day.bookings === 0
                          ? undefined
                          : { height: `${Math.max(8, (day.bookings / most) * 100)}%` }
                      }
                    />
                  </li>
                ))}
              </ol>
              <p className="mt-2 flex justify-between text-xs text-muted-foreground tabular-nums">
                <span>1</span>
                <span>Busiest day: {most}</span>
                <span>{data.days.length}</span>
              </p>
            </>
          )}
        </div>
        <div className="rounded-xl border bg-card p-4">
          <h3 className="font-sans text-sm font-medium text-muted-foreground">
            Where they came from
          </h3>
          <ul className="mt-3 grid gap-3 text-sm">
            {data.bySource.map((row) => (
              <li key={row.source}>
                <p className="flex items-baseline justify-between gap-3">
                  <span>{BOOKING_SOURCE_LABELS[row.source]}</span>
                  <span className="font-medium tabular-nums">
                    {row.bookings}, {formatPounds(row.incomePence)}
                  </span>
                </p>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{
                      width: `${data.bookings === 0 ? 0 : (row.bookings / data.bookings) * 100}%`,
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/** P-29: bookings as a CSV file for any dates. Owner and firm admin. */
export function ExportBookings() {
  const me = useMe();
  const today = ukDay(new Date());
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  if (!(FIRM_MANAGERS as readonly string[]).includes(me.role)) return null;
  const valid = from !== "" && to !== "" && from <= to;

  return (
    <section className="mt-8 border-t pt-5">
      <h2 className="font-sans text-base font-semibold">Export bookings</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        A CSV file of every booking with an appointment between two dates, up to a year. It opens in
        Excel or Google Sheets.
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm font-medium">
          From
          <Input
            type="date"
            value={from}
            max={to || undefined}
            onChange={(e) => setFrom(e.target.value)}
            className="h-10 w-40 text-base md:text-base"
          />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          To
          <Input
            type="date"
            value={to}
            min={from || undefined}
            onChange={(e) => setTo(e.target.value)}
            className="h-10 w-40 text-base md:text-base"
          />
        </label>
        {valid ? (
          <a
            href={`/api/portal/export/bookings?from=${from}&to=${to}`}
            download
            className={buttonVariants({ variant: "outline", className: "h-10" })}
          >
            <Download aria-hidden /> Download CSV
          </a>
        ) : (
          <p className="pb-2 text-sm text-destructive">The end date is before the start date.</p>
        )}
      </div>
    </section>
  );
}
