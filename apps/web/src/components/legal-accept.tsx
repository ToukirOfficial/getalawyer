"use client";

import { useState } from "react";
import { toast } from "sonner";
import type { FirmLegalDto } from "@gal/shared";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { useFormAction } from "@/lib/use-form";
import { useMe } from "./app-shell";
import { FormError, TickField } from "./form";
import { ErrorState, LoadingBlock } from "./states";
import { DoneBadge } from "./status-badge";
import { Button } from "./ui/button";

/** The firm terms and the Data Processing Agreement: read them, then the owner accepts. */
export function LegalAccept({ onAccepted }: { onAccepted?: () => void }) {
  const me = useMe();
  const legal = useApi<FirmLegalDto[]>("/portal/legal");
  const [ticked, setTicked] = useState(false);
  const form = useFormAction();

  if (legal.error) return <ErrorState error={legal.error} onRetry={legal.reload} />;
  if (!legal.data) return <LoadingBlock rows={2} />;
  const waiting = legal.data.filter((document) => document.needsAcceptance);

  async function accept() {
    if (!ticked) return form.setError("Tick the box to accept.");
    const ok = await form.run(() => api("/portal/legal/accept", { method: "POST" }));
    if (ok) {
      toast.success("Accepted. Thank you.");
      setTicked(false);
      legal.reload();
      onAccepted?.();
    }
  }

  return (
    <div className="grid max-w-2xl gap-4">
      {legal.data.map((document) => (
        <details key={document.key} className="group rounded-xl border bg-card">
          <summary className="flex min-h-12 cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-2.5 font-medium">
            <span>
              {document.title}{" "}
              <span className="text-sm font-normal text-muted-foreground">
                version {document.version}
              </span>
            </span>
            <DoneBadge done={!document.needsAcceptance} />
          </summary>
          <div className="border-t px-4 py-3">
            <p className="max-h-80 overflow-auto text-sm whitespace-pre-wrap">{document.body}</p>
            <p className="mt-3 text-xs text-muted-foreground">
              Published {formatDate(document.publishedAt)}
              {document.acceptedAt && !document.needsAcceptance
                ? ` · accepted ${formatDate(document.acceptedAt)}`
                : ""}
            </p>
          </div>
        </details>
      ))}
      {waiting.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Your firm has accepted the current versions.
        </p>
      ) : me.role !== "owner" ? (
        <p className="text-sm text-muted-foreground">
          Only the firm&apos;s owner can accept these for the firm.
        </p>
      ) : (
        <>
          <TickField checked={ticked} onChange={(e) => setTicked(e.target.checked)}>
            I have read and accept the {waiting.map((document) => document.title).join(" and the ")}{" "}
            on behalf of {me.firm?.name}.
          </TickField>
          <FormError message={form.error} />
          <Button size="touch" className="w-fit" disabled={form.busy} onClick={accept}>
            {form.busy ? "Saving…" : "Accept"}
          </Button>
        </>
      )}
    </div>
  );
}
