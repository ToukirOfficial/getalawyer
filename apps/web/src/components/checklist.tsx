"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  CHECK_HINTS,
  CHECK_LABELS,
  type CheckItem,
  type CheckKind,
  type ChecklistDto,
  type VideoCheckDto,
} from "@gal/shared";
import { api } from "@/lib/api";
import { formatDateTime, formatDayTime } from "@/lib/format";
import { useFormAction } from "@/lib/use-form";
import { type AdminAction, ActionDialog } from "./action-dialog";
import { FormError, TickField } from "./form";
import { DoneBadge } from "./status-badge";
import { Button, buttonVariants } from "./ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";

/** Check 1, and every re-check: tick each thing seen on the register. */
export function RegisterTicksDialog({
  open,
  title,
  ticks,
  submitLabel,
  onClose,
  run,
}: {
  open: boolean;
  title: string;
  ticks: CheckItem[];
  submitLabel: string;
  onClose: () => void;
  run: (items: string[]) => Promise<unknown>;
}) {
  const form = useFormAction();
  const [ticked, setTicked] = useState<string[]>([]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (ticked.length !== ticks.length) {
      return form.setError("Tick every item. If one is not right, reject with the reason instead.");
    }
    const ok = await form.run(() => run(ticked));
    if (ok) {
      setTicked([]);
      onClose();
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Open the register link first. Tick only what you saw there yourself.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-2" noValidate>
          {ticks.map((tick) => (
            <TickField
              key={tick.key}
              checked={ticked.includes(tick.key)}
              onChange={(event) =>
                setTicked(
                  event.target.checked
                    ? [...ticked, tick.key]
                    : ticked.filter((key) => key !== tick.key),
                )
              }
            >
              {tick.label}
            </TickField>
          ))}
          <FormError message={form.error} />
          <DialogFooter>
            <Button type="submit" size="touch" disabled={form.busy}>
              {form.busy ? "Saving…" : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * PRD 5.10: the checks a firm, individual or lawyer needs before approval. Each tick is saved
 * with the verifier's name; approval appears once all are done.
 */
export function Checklist({
  checklist,
  base,
  canAct,
  identity,
  videoCheck,
  onChanged,
}: {
  checklist: ChecklistDto;
  /** "/admin/firms/:id" or "/admin/lawyers/:id". */
  base: string;
  /** False when approved, for support, or on the staff member's linked firm. */
  canAct: boolean;
  identity?: { registerName: string | null; payoutName: string | null };
  videoCheck?: VideoCheckDto | null;
  onChanged: () => void;
}) {
  const [action, setAction] = useState<AdminAction>();
  const [registerOpen, setRegisterOpen] = useState(false);
  const done = (kind: CheckKind) => checklist.done.find((check) => check.kind === kind);
  const left = checklist.needed.filter((kind) => !done(kind)).length;
  const tick = (kind: CheckKind, items: string[] = []) =>
    api(`${base}/checks`, { method: "POST", json: { kind, items } });

  const confirm: Record<Exclude<CheckKind, "register">, AdminAction> = {
    contact: {
      title: "Contact check done?",
      description: "Saved with your name and the time.",
      tick: "I called or emailed using the contact details on the register, and they confirmed the application.",
      confirmLabel: "Save",
      done: "Contact check saved.",
      run: () => tick("contact"),
    },
    identity: {
      title: "Do the names match?",
      description: `Register: ${identity?.registerName ?? "read it on the register"}. Payout account: ${identity?.payoutName ?? "not set up"}.`,
      tick: "The name on the payout account is the same person as the name on the register.",
      confirmLabel: "Save",
      done: "Identity check saved.",
      run: () => tick("identity"),
    },
    video: {
      title: "Video check done?",
      description: "Saved with your name and the time. Nothing from the call is kept.",
      tick: "The camera was on and the photo ID matched the name on the register.",
      confirmLabel: "Save",
      done: "Video check saved.",
      run: () => tick("video"),
    },
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Checks before approval</CardTitle>
        <CardDescription>
          {left === 0
            ? "Every check is done."
            : `${left} of ${checklist.needed.length} still to do. Approve appears once all are done.`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {checklist.needed.map((kind) => {
            const check = done(kind);
            return (
              <li key={kind} className="grid gap-2 py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">{CHECK_LABELS[kind]}</p>
                  <DoneBadge done={check !== undefined} />
                </div>
                <p className="text-sm text-muted-foreground">
                  {check
                    ? `${check.by ?? "Someone"}, ${formatDateTime(check.at)}`
                    : CHECK_HINTS[kind]}
                </p>
                {kind === "identity" && identity ? (
                  <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
                    <dt className="text-muted-foreground">Name on register</dt>
                    <dd className="font-medium">
                      {identity.registerName ?? "Read it on the register"}
                    </dd>
                    <dt className="text-muted-foreground">Payout account</dt>
                    <dd className="font-medium">{identity.payoutName ?? "Not set up yet"}</dd>
                  </dl>
                ) : null}
                {kind === "video" ? (
                  <p className="text-sm">
                    {videoCheck
                      ? `Booked for ${formatDayTime(videoCheck.startsAt)} with ${videoCheck.verifierName}.`
                      : "Not booked yet. The lawyer books it from their portal."}
                    {videoCheck && new Date(videoCheck.startsAt) > new Date()
                      ? " You can tick it once the call has started."
                      : ""}
                  </p>
                ) : null}
                {canAct ? (
                  <div className="flex flex-wrap gap-2">
                    {check ? (
                      <Button
                        variant="ghost"
                        className="h-11"
                        onClick={() =>
                          setAction({
                            title: `Undo the ${CHECK_LABELS[kind].toLowerCase()}?`,
                            description: "It goes back to the list. The undo is recorded.",
                            confirmLabel: "Undo",
                            destructive: true,
                            done: "Undone.",
                            run: () => api(`${base}/checks/${kind}`, { method: "DELETE" }),
                          })
                        }
                      >
                        Undo
                      </Button>
                    ) : kind === "register" ? (
                      <Button
                        variant="outline"
                        className="h-11"
                        onClick={() => setRegisterOpen(true)}
                      >
                        Tick what I saw
                      </Button>
                    ) : (
                      <>
                        {kind === "video" && videoCheck?.status === "booked" ? (
                          <Link
                            href={`/admin/video-checks/${videoCheck.id}/call`}
                            className={buttonVariants({ variant: "outline", className: "h-11" })}
                          >
                            Open the call
                          </Link>
                        ) : null}
                        <Button
                          variant="outline"
                          className="h-11"
                          disabled={
                            (kind === "identity" && !identity?.payoutName) ||
                            (kind === "video" &&
                              (!videoCheck || new Date(videoCheck.startsAt) > new Date()))
                          }
                          onClick={() => setAction(confirm[kind])}
                        >
                          {kind === "identity"
                            ? "Names match"
                            : kind === "video"
                              ? "Video check done"
                              : "Contact confirmed"}
                        </Button>
                      </>
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </CardContent>
      <RegisterTicksDialog
        open={registerOpen}
        title="Register check"
        ticks={checklist.registerTicks}
        submitLabel="Save register check"
        onClose={() => setRegisterOpen(false)}
        run={async (items) => {
          await tick("register", items);
          toast.success("Register check saved.");
          onChanged();
        }}
      />
      <ActionDialog action={action} onClose={() => setAction(undefined)} onDone={onChanged} />
    </Card>
  );
}
