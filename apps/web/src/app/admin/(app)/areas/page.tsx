"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { toast } from "sonner";
import type { AdminAreaDto } from "@gal/shared";
import { api, asApiError } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { useFormAction } from "@/lib/use-form";
import { PageHeader, useMe } from "@/components/app-shell";
import { FormError, TextAreaField, TextField, TickField } from "@/components/form";
import { ErrorState, LoadingBlock } from "@/components/states";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

function AreaDialog({
  area,
  onClose,
  onSaved,
}: {
  /** "new" to add one. */
  area: AdminAreaDto | "new" | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const form = useFormAction();
  const current = area === "new" ? undefined : area;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const json = {
      name: data.get("name"),
      intro: data.get("intro"),
      crisis: data.get("crisis") === "on",
      immigration: data.get("immigration") === "on",
      blocked: data.get("blocked") === "on",
    };
    const ok = await form.run(() =>
      current
        ? api(`/admin/areas/${current.id}`, { method: "PATCH", json })
        : api("/admin/areas", { method: "POST", json }),
    );
    if (ok) {
      toast.success("Saved.");
      onClose();
      onSaved();
    }
  }

  return (
    <Dialog open={area !== undefined} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{current ? `Edit ${current.name}` : "Add an area of law"}</DialogTitle>
          <DialogDescription>
            Firms and lawyers pick from this list, and clients filter by it.
          </DialogDescription>
        </DialogHeader>
        <form key={current?.id ?? "new"} onSubmit={submit} className="grid gap-4" noValidate>
          <TextField
            label="Name"
            name="name"
            defaultValue={current?.name}
            required
            error={form.fields.name}
          />
          <TextAreaField
            label="Introduction"
            name="intro"
            defaultValue={current?.intro ?? ""}
            maxLength={600}
            hint="Optional. Opens the area's public page."
            error={form.fields.intro}
          />
          <TickField name="crisis" defaultChecked={current?.crisis}>
            Crisis area: clients tick &quot;this service is not for emergencies&quot; before paying.
          </TickField>
          <TickField name="immigration" defaultChecked={current?.immigration}>
            Immigration work: services need an IAA level and category, and IAA firms can only offer
            these areas.
          </TickField>
          <TickField name="blocked" defaultChecked={current?.blocked}>
            Blocked: cannot be offered at all (personal injury, because of the referral fee ban).
          </TickField>
          <FormError message={form.error} />
          <DialogFooter>
            <Button type="submit" size="touch" disabled={form.busy}>
              {form.busy ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function AreasPage() {
  const me = useMe();
  const canEdit = me.role === "platform_admin";
  const areas = useApi<AdminAreaDto[]>("/admin/areas");
  const [editing, setEditing] = useState<AdminAreaDto | "new">();
  const [moving, setMoving] = useState(false);

  async function move(index: number, by: -1 | 1) {
    if (!areas.data) return;
    const ids = areas.data.map((area) => area.id);
    const target = index + by;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target]!, ids[index]!];
    setMoving(true);
    try {
      await api("/admin/areas/order", { method: "PUT", json: { ids } });
      areas.reload();
    } catch (e) {
      toast.error(asApiError(e).message);
    } finally {
      setMoving(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Areas of law"
        action={
          canEdit ? (
            <Button size="touch" onClick={() => setEditing("new")}>
              <Plus aria-hidden /> Add area
            </Button>
          ) : null
        }
      >
        The order here is the order clients see.
      </PageHeader>
      {areas.error ? (
        <ErrorState error={areas.error} onRetry={areas.reload} />
      ) : !areas.data ? (
        <LoadingBlock />
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {areas.data.map((area, index) => (
            <li key={area.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {area.name}
                  {area.crisis ? (
                    <span className="rounded-full bg-warn-soft px-2.5 py-0.5 text-xs font-medium text-warn">
                      Crisis
                    </span>
                  ) : null}
                  {area.immigration ? (
                    <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                      Immigration
                    </span>
                  ) : null}
                  {area.blocked ? (
                    <span className="rounded-full bg-destructive/10 px-2.5 py-0.5 text-xs font-medium text-destructive">
                      Blocked
                    </span>
                  ) : null}
                </p>
                <p className="truncate text-sm text-muted-foreground">
                  {area.intro ?? "No introduction yet"}
                </p>
              </div>
              {canEdit ? (
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    className="size-11"
                    aria-label={`Move ${area.name} up`}
                    disabled={moving || index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp className="size-4.5" aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    className="size-11"
                    aria-label={`Move ${area.name} down`}
                    disabled={moving || index === areas.data!.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown className="size-4.5" aria-hidden />
                  </Button>
                  <Button variant="outline" className="h-11" onClick={() => setEditing(area)}>
                    Edit
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <AreaDialog area={editing} onClose={() => setEditing(undefined)} onSaved={areas.reload} />
    </>
  );
}
