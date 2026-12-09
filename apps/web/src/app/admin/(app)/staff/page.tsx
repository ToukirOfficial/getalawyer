"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { ROLE_LABELS, type StaffDto, STAFF_KINDS } from "@gal/shared";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { useFormAction } from "@/lib/use-form";
import { PageHeader } from "@/components/app-shell";
import { FormError, SelectField, TextField } from "@/components/form";
import { EmptyState, ErrorState, LoadingBlock } from "@/components/states";
import { Pill } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Kind = (typeof STAFF_KINDS)[number];
const KIND_OF: Record<string, Kind> = {
  platform_admin: "admin",
  support: "support",
  platform_verifier: "verifier",
};
const KIND_LABELS: Record<Kind, string> = {
  admin: "Admin: everything, including money and staff",
  support: "Support: reads everything, changes nothing",
  verifier: "Verifier: checks firms and lawyers only",
};

function StaffDialog({
  editing,
  onClose,
  onSaved,
}: {
  /** "new" to add someone. */
  editing: StaffDto | "new" | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const firms = useApi<{ id: string; name: string }[]>(editing ? "/admin/staff/firms" : null);
  const form = useFormAction();
  const current = editing === "new" ? undefined : editing;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const linked = data.get("linkedFirmId");
    const choice = { kind: data.get("kind"), linkedFirmId: linked ? linked : null };
    const ok = await form.run(() =>
      current
        ? api(`/admin/staff/${current.id}`, { method: "PATCH", json: choice })
        : api("/admin/staff", {
            method: "POST",
            json: { ...choice, name: data.get("name"), email: data.get("email") },
          }),
    );
    if (ok) {
      toast.success(current ? "Saved." : "Added. They have been emailed a link to set a password.");
      onClose();
      onSaved();
    }
  }

  return (
    <Dialog open={editing !== undefined} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{current ? `Change ${current.name}` : "Add a member of staff"}</DialogTitle>
          <DialogDescription>
            A linked firm is one they work for or have a tie to. They can never check, act on or
            view it.
          </DialogDescription>
        </DialogHeader>
        <form key={current?.id ?? "new"} onSubmit={submit} className="grid gap-4" noValidate>
          {current ? null : (
            <>
              <TextField label="Name" name="name" required error={form.fields.name} />
              <TextField
                label="Email"
                name="email"
                type="email"
                autoComplete="off"
                required
                error={form.fields.email}
              />
            </>
          )}
          <SelectField
            label="Role"
            name="kind"
            defaultValue={current ? KIND_OF[current.role] : "verifier"}
            error={form.fields.kind}
          >
            {STAFF_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {KIND_LABELS[kind]}
              </option>
            ))}
          </SelectField>
          {firms.error ? (
            <ErrorState error={firms.error} onRetry={firms.reload} />
          ) : !firms.data ? (
            <LoadingBlock rows={1} />
          ) : (
            <SelectField
              label="Linked firm"
              name="linkedFirmId"
              defaultValue={current?.linkedFirm?.id ?? ""}
              hint="Optional. Pick the firm if this person practises law or has a tie to one."
              error={form.fields.linkedFirmId}
            >
              <option value="">None</option>
              {firms.data.map((firm) => (
                <option key={firm.id} value={firm.id}>
                  {firm.name}
                </option>
              ))}
            </SelectField>
          )}
          <FormError message={form.error} />
          <DialogFooter>
            <Button type="submit" size="touch" disabled={form.busy || !firms.data}>
              {form.busy ? "Saving…" : current ? "Save" : "Add and email them"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A-23: platform staff, their role and their linked firm. Admin only. */
export default function StaffPage() {
  const staff = useApi<StaffDto[]>("/admin/staff");
  const [editing, setEditing] = useState<StaffDto | "new">();

  return (
    <>
      <PageHeader
        title="Staff"
        action={
          <Button size="touch" onClick={() => setEditing("new")}>
            <Plus aria-hidden /> Add staff
          </Button>
        }
      >
        Who works on the platform, what they can do, and the firm each one must never check.
      </PageHeader>
      {staff.error ? (
        <ErrorState error={staff.error} onRetry={staff.reload} />
      ) : !staff.data ? (
        <LoadingBlock />
      ) : staff.data.length === 0 ? (
        <EmptyState title="No staff yet">Add a verifier or a support person.</EmptyState>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {staff.data.map((person) => (
            <li key={person.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  <span className="truncate">{person.name}</span>
                  <Pill
                    label={ROLE_LABELS[person.role]}
                    tone={person.role === "platform_admin" ? "good" : "quiet"}
                  />
                  {person.isYou ? <Pill label="You" tone="quiet" /> : null}
                </p>
                <p className="truncate text-sm text-muted-foreground">
                  {person.email} ·{" "}
                  {person.linkedFirm ? `linked to ${person.linkedFirm.name}` : "no linked firm"} ·
                  added {formatDate(person.createdAt)}
                </p>
              </div>
              {person.isYou ? (
                <p className="text-sm text-muted-foreground">Another admin changes yours</p>
              ) : (
                <Button
                  variant="outline"
                  className="h-11"
                  aria-label={`Change ${person.name}`}
                  onClick={() => setEditing(person)}
                >
                  Change
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <StaffDialog editing={editing} onClose={() => setEditing(undefined)} onSaved={staff.reload} />
    </>
  );
}
