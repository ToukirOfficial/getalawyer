"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useFormAction } from "@/lib/use-form";
import { FormError, TextAreaField, TickField } from "./form";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";

export interface AdminAction {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  /** Ask for a reason the firm will read. */
  reason?: boolean;
  /** What to call the reason box, when "Reason" does not fit. */
  reasonLabel?: string;
  /** Who reads the reason, when it is not the firm. */
  reasonHint?: string;
  /** A statement the admin must tick before confirming. */
  tick?: string;
  done: string;
  run: (input: { reason: string }) => Promise<unknown>;
}

/** One confirm dialog for every admin decision: approve, reject, suspend, lift. */
export function ActionDialog({
  action,
  onClose,
  onDone,
}: {
  action: AdminAction | undefined;
  onClose: () => void;
  onDone: () => void;
}) {
  const [ticked, setTicked] = useState(false);
  const form = useFormAction();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action) return;
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
    const ok = await form.run(() => action.run({ reason }));
    if (ok) {
      toast.success(action.done);
      setTicked(false);
      onClose();
      onDone();
    }
  }

  return (
    <Dialog
      open={action !== undefined}
      onOpenChange={(open) => {
        if (open) return;
        setTicked(false);
        form.setError(undefined);
        onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{action?.title}</DialogTitle>
          <DialogDescription>{action?.description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4" noValidate>
          {action?.reason ? (
            <TextAreaField
              label={action.reasonLabel ?? "Reason"}
              name="reason"
              required
              maxLength={1000}
              hint={action.reasonHint ?? "The firm reads this in its email and in the portal."}
              error={form.fields.reason}
            />
          ) : null}
          {action?.tick ? (
            <TickField checked={ticked} onChange={(e) => setTicked(e.target.checked)}>
              {action.tick}
            </TickField>
          ) : null}
          <FormError message={form.fields.reason ? undefined : form.error} />
          <DialogFooter>
            <Button type="button" variant="outline" className="h-11" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={action?.destructive ? "destructive" : "default"}
              className="h-11"
              disabled={form.busy || (action?.tick !== undefined && !ticked)}
            >
              {form.busy ? "Saving…" : action?.confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Label and value pairs in a detail card. */
export function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[10rem_1fr]">
      {items.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 break-words">{value || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}
