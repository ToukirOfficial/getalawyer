"use client";

import { useState } from "react";
import Link from "next/link";
import { BadgeCheck, FileText, RotateCw } from "lucide-react";
import { type AdminInvoiceDto, INVOICE_STATUS_LABELS, INVOICE_STATUSES } from "@gal/shared";
import { api } from "@/lib/api";
import { formatDate, formatPounds } from "@/lib/format";
import { type AdminAction, ActionDialog } from "@/components/action-dialog";
import { AdminList } from "@/components/admin-list";
import { useMe } from "@/components/app-shell";
import {
  InvoiceLines,
  invoiceNote,
  InvoiceStatusPill,
  monthLabel,
} from "@/components/firm-billing";
import { Pill } from "@/components/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";

/** A-10: every firm's monthly invoice, failed payments, retry and mark paid. */
export default function InvoicesPage() {
  const me = useMe();
  const [action, setAction] = useState<AdminAction>();
  const [reload, setReload] = useState<() => void>(() => () => undefined);
  const canAct = me.role === "platform_admin";

  const open = (next: AdminAction, refresh: () => void) => {
    setReload(() => refresh);
    setAction(next);
  };
  const retry = (invoice: AdminInvoiceDto): AdminAction => ({
    title: "Try the card again?",
    description: `${invoice.firm.name} is charged ${formatPounds(invoice.totalPence)} for ${invoice.number} now. If it fails again the invoice stays as it is.`,
    confirmLabel: "Charge the card",
    done: "Done. See the invoice for the result.",
    run: () => api(`/admin/invoices/${invoice.id}/retry`, { method: "POST" }),
  });
  const markPaid = (invoice: AdminInvoiceDto): AdminAction => ({
    title: "Mark as paid?",
    description: `Only when ${invoice.firm.name} has paid ${formatPounds(invoice.totalPence)} another way, such as a bank transfer. No card is charged. If nothing else is unpaid, the firm is shown in search again.`,
    confirmLabel: "Mark paid",
    tick: "I have seen the money arrive.",
    done: "Marked as paid.",
    run: () => api(`/admin/invoices/${invoice.id}/mark-paid`, { method: "POST" }),
  });

  return (
    <>
      <AdminList<AdminInvoiceDto>
        title="Invoices"
        intro="Monthly fee invoices. A failed charge is tried again 3 and 7 days after the invoice date; after that the firm is hidden from search until it pays."
        path="/admin/invoices"
        searchLabel="Search by firm or invoice number"
        statuses={INVOICE_STATUSES}
        statusLabels={INVOICE_STATUS_LABELS}
        row={(invoice, refresh) => (
          <li key={invoice.id} className="px-4 py-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <div className="min-w-0 flex-1 basis-64">
                <Link
                  href={`/admin/firms/${invoice.firm.id}`}
                  className="inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline"
                >
                  {invoice.firm.name}
                </Link>
                <p className="text-sm text-muted-foreground tabular-nums">
                  {invoice.number}, {monthLabel(invoice.period)}, made{" "}
                  {formatDate(invoice.createdAt)}
                </p>
              </div>
              <span className="font-medium tabular-nums">{formatPounds(invoice.totalPence)}</span>
              <InvoiceStatusPill status={invoice.status} />
              {invoice.firm.hidden ? <Pill label="Firm hidden" tone="bad" /> : null}
              {!invoice.firm.hasCard && invoice.status !== "paid" ? (
                <Pill label="No card" tone="waiting" />
              ) : null}
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {invoiceNote(invoice)}
              {invoice.paidByHand ? " Marked paid by an admin." : ""}
            </p>
            <InvoiceLines invoice={invoice} />
            <div className="mt-2 flex flex-wrap gap-2">
              {invoice.pdfReady ? (
                <a
                  href={`/api/admin/invoices/${invoice.id}/pdf`}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonVariants({ variant: "outline", className: "h-11" })}
                >
                  <FileText aria-hidden /> Download PDF
                  <span className="sr-only">of {invoice.number}</span>
                </a>
              ) : null}
              {canAct && invoice.status !== "paid" ? (
                <>
                  <Button
                    variant="outline"
                    className="h-11"
                    onClick={() => open(retry(invoice), refresh)}
                  >
                    <RotateCw aria-hidden /> Retry charge
                  </Button>
                  <Button
                    variant="outline"
                    className="h-11"
                    onClick={() => open(markPaid(invoice), refresh)}
                  >
                    <BadgeCheck aria-hidden /> Mark paid
                  </Button>
                </>
              ) : null}
            </div>
          </li>
        )}
      />
      <ActionDialog action={action} onClose={() => setAction(undefined)} onDone={reload} />
    </>
  );
}
