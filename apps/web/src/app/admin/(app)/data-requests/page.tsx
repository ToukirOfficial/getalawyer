"use client";

import { useState } from "react";
import { toast } from "sonner";
import type { DataRequestPreviewDto, DataRequestRowDto } from "@gal/shared";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { useFormAction } from "@/lib/use-form";
import { Facts } from "@/components/action-dialog";
import { PageHeader } from "@/components/app-shell";
import { FormError, TextField } from "@/components/form";
import { EmptyState, ErrorState, LoadingBlock } from "@/components/states";
import { Pill } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

function DeleteDialog({
  email,
  open,
  onClose,
  onDone,
}: {
  email: string;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const form = useFormAction();
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const confirm = String(new FormData(event.currentTarget).get("confirm") ?? "");
    const ok = await form.run(() =>
      api("/admin/data-requests/delete", { method: "POST", json: { email, confirm } }),
    );
    if (ok) {
      toast.success("The client's data is deleted.");
      onClose();
      onDone();
    }
  }
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete this client&apos;s data?</DialogTitle>
          <DialogDescription>
            Their name, email, phone and what they wrote are removed from every booking, and the
            emails and texts sent to them are deleted. Amounts paid, refunds and fees stay for the
            accounts. This cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <TextField
            label="Type the email address again"
            name="confirm"
            type="email"
            autoComplete="off"
            required
            error={form.fields.confirm}
          />
          <FormError message={form.fields.confirm ? undefined : form.error} />
          <DialogFooter>
            <Button type="button" variant="outline" className="h-11" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" className="h-11" disabled={form.busy}>
              {form.busy ? "Deleting…" : "Delete their data"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A-15: a client asks for a copy of their data, or for it to be deleted (PRD 5.12). */
export default function DataRequestsPage() {
  const history = useApi<DataRequestRowDto[]>("/admin/data-requests");
  const lookup = useFormAction();
  const [found, setFound] = useState<{ email: string; preview: DataRequestPreviewDto }>();
  const [exporting, setExporting] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function search(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    setFound(undefined);
    await lookup.run(async () => {
      const preview = await api<DataRequestPreviewDto>("/admin/data-requests/preview", {
        method: "POST",
        json: { email },
      });
      setFound({ email, preview });
    });
  }

  async function download() {
    if (!found) return;
    setExporting(true);
    try {
      const data = await api<unknown>("/admin/data-requests/export", {
        method: "POST",
        json: { email: found.email },
      });
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `client-data-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success("Downloaded. Send it to the client from the support inbox.");
      history.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The copy could not be made.");
    } finally {
      setExporting(false);
    }
  }

  const preview = found?.preview;
  return (
    <>
      <PageHeader title="Client data requests">
        Find what we hold for a client by their email address, then send them a copy or delete it.
      </PageHeader>

      <div className="grid max-w-3xl gap-6">
        <Card>
          <CardContent>
            <form
              onSubmit={search}
              className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"
              noValidate
            >
              <TextField
                label="Client's email address"
                name="email"
                type="email"
                autoComplete="off"
                required
                error={lookup.fields.email}
              />
              <Button type="submit" size="touch" disabled={lookup.busy}>
                {lookup.busy ? "Looking…" : "Look up"}
              </Button>
            </form>
            <div className="mt-3">
              <FormError message={lookup.fields.email ? undefined : lookup.error} />
            </div>
          </CardContent>
        </Card>

        {preview && found ? (
          <Card>
            <CardHeader>
              <CardTitle>{preview.emailMasked}</CardTitle>
              <CardDescription>What we hold for this address.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-5">
              <Facts
                items={[
                  ["Bookings", String(preview.bookings)],
                  ["Still to come", String(preview.upcoming)],
                  ["Firms", preview.firms.join(", ")],
                  ["Emails and texts", String(preview.messages)],
                ]}
              />
              {preview.upcoming > 0 ? (
                <p className="rounded-xl border border-warn/40 bg-warn-soft px-4 py-3 text-sm">
                  The data can be deleted once the bookings still to come are over or cancelled.
                </p>
              ) : null}
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button size="touch" onClick={() => void download()} disabled={exporting}>
                  {exporting ? "Preparing…" : "Download a copy"}
                </Button>
                <Button
                  size="touch"
                  variant="outline"
                  className="text-destructive"
                  disabled={preview.upcoming > 0}
                  onClick={() => setDeleting(true)}
                >
                  Delete their data
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}

        <section className="grid gap-3">
          <h2 className="font-heading text-lg font-semibold">Requests handled</h2>
          {history.error ? (
            <ErrorState error={history.error} onRetry={history.reload} />
          ) : !history.data ? (
            <LoadingBlock rows={3} />
          ) : history.data.length === 0 ? (
            <EmptyState title="No requests yet">
              Each copy sent and each deletion is listed here, with who handled it.
            </EmptyState>
          ) : (
            <ul className="divide-y overflow-hidden rounded-xl border bg-card">
              {history.data.map((row) => (
                <li
                  key={row.id}
                  className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{row.emailMasked}</span>
                    <span className="block truncate text-sm text-muted-foreground">
                      {row.handledBy}, {row.bookings} booking{row.bookings === 1 ? "" : "s"}
                    </span>
                  </span>
                  <Pill
                    label={row.kind === "export" ? "Copy sent" : "Deleted"}
                    tone={row.kind === "export" ? "quiet" : "bad"}
                  />
                  <time
                    dateTime={row.at}
                    className="text-sm whitespace-nowrap text-muted-foreground tabular-nums"
                  >
                    {formatDateTime(row.at)}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {found ? (
        <DeleteDialog
          email={found.email}
          open={deleting}
          onClose={() => setDeleting(false)}
          onDone={() => {
            setFound(undefined);
            history.reload();
          }}
        />
      ) : null}
    </>
  );
}
