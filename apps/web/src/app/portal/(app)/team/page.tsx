"use client";

import { useState } from "react";
import { MoreHorizontal, UserPlus } from "lucide-react";
import { toast } from "sonner";
import {
  type InviteDto,
  type MemberDto,
  REGULATOR_SHORT,
  ROLE_LABELS,
  type TeamDto,
} from "@gal/shared";
import { api, asApiError } from "@/lib/api";
import { formatDate, initials } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { PageHeader, useMe } from "@/components/app-shell";
import { FormError, TextField } from "@/components/form";
import { EmptyState, ErrorState, LoadingBlock } from "@/components/states";
import { LawyerStatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

function InviteDialog({
  open,
  onOpenChange,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(undefined);
    setFields({});
    try {
      await api("/portal/invites", {
        method: "POST",
        json: { name: form.get("name"), email: form.get("email"), role: form.get("role") },
      });
      toast.success("Invite sent. The link works for 7 days.");
      onOpenChange(false);
      onDone();
    } catch (e) {
      const err = asApiError(e);
      setFields(err.fields);
      setError(Object.keys(err.fields).length ? undefined : err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invite someone</DialogTitle>
          <DialogDescription>
            They get an email with a link to set their password.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <TextField label="Name" name="name" autoComplete="off" required error={fields.name} />
          <TextField
            label="Email"
            name="email"
            type="email"
            autoComplete="off"
            required
            error={fields.email}
          />
          <div className="grid gap-1.5">
            <Label htmlFor="invite-role">Role</Label>
            <NativeSelect
              id="invite-role"
              name="role"
              defaultValue="lawyer"
              className="w-full [&_select]:h-11 [&_select]:text-base"
            >
              <NativeSelectOption value="lawyer">
                Lawyer — gives advice and takes calls
              </NativeSelectOption>
              <NativeSelectOption value="firm_admin">
                Firm admin — front desk, manages bookings
              </NativeSelectOption>
            </NativeSelect>
          </div>
          <FormError message={error} />
          <DialogFooter>
            <Button type="submit" size="touch" disabled={busy}>
              {busy ? "Sending…" : "Send invite"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MemberRow({
  member,
  isOwner,
  onChanged,
}: {
  member: MemberDto;
  isOwner: boolean;
  onChanged: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const canChange = isOwner && !member.isYou && member.role !== "owner";

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await action();
      toast.success(done);
      onChanged();
    } catch (e) {
      toast.error(asApiError(e).message);
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }
  const setRole = (role: "lawyer" | "firm_admin") =>
    run(
      () => api(`/portal/members/${member.id}`, { method: "PATCH", json: { role } }),
      `${member.name} is now ${role === "lawyer" ? "a lawyer" : "a firm admin"}.`,
    );

  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-secondary text-sm font-semibold text-secondary-foreground">
        {initials(member.name)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 font-medium">
          <span className="truncate">{member.name}</span>
          {member.isYou ? (
            <span className="text-xs font-normal text-muted-foreground">You</span>
          ) : null}
        </p>
        <p className="truncate text-sm text-muted-foreground">
          {ROLE_LABELS[member.role]} · {member.email}
        </p>
        {member.lawyer ? (
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <LawyerStatusBadge status={member.lawyer.status} />
            {member.lawyer.worksForUsAt ? null : (
              <span className="rounded-full bg-warn-soft px-2 py-0.5 font-medium text-warn">
                Not yet confirmed by the owner
              </span>
            )}
            {REGULATOR_SHORT[member.lawyer.regulator]} {member.lawyer.regulatorNumber}
            {member.lawyer.areas.length ? ` · ${member.lawyer.areas.join(", ")}` : ""}
          </p>
        ) : null}
        {isOwner && member.lawyer && !member.lawyer.worksForUsAt ? (
          <div className="mt-2 grid gap-1">
            <Button
              size="touch"
              variant="outline"
              className="w-fit"
              disabled={busy}
              onClick={() =>
                run(
                  () => api(`/portal/members/${member.id}/works-for-us`, { method: "POST" }),
                  `You confirmed ${member.name} works for the firm.`,
                )
              }
            >
              Confirm {member.name} works for us
            </Button>
            <p className="text-xs text-muted-foreground">
              Our team checks this before {member.name} can take bookings.
            </p>
          </div>
        ) : null}
      </div>
      {canChange ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-lg"
                className="size-11"
                aria-label={`Actions for ${member.name}`}
                disabled={busy}
              />
            }
          >
            <MoreHorizontal className="size-5" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            {member.role === "lawyer" ? (
              <DropdownMenuItem onClick={() => setRole("firm_admin")}>
                Make firm admin
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => setRole("lawyer")}>Make lawyer</DropdownMenuItem>
            )}
            <DropdownMenuItem variant="destructive" onClick={() => setConfirming(true)}>
              Remove from firm
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {member.name}?</DialogTitle>
            <DialogDescription>
              They are logged out now and can no longer log in. The firm keeps their records.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" className="h-11" onClick={() => setConfirming(false)}>
              Keep
            </Button>
            <Button
              variant="destructive"
              className="h-11"
              disabled={busy}
              onClick={() =>
                run(
                  () => api(`/portal/members/${member.id}`, { method: "DELETE" }),
                  `${member.name} was removed.`,
                )
              }
            >
              Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </li>
  );
}

function InviteRow({ invite, onChanged }: { invite: InviteDto; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await action();
      toast.success(done);
      onChanged();
    } catch (e) {
      toast.error(asApiError(e).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{invite.name}</p>
        <p className="truncate text-sm text-muted-foreground">
          {ROLE_LABELS[invite.role]} · {invite.email}
        </p>
        <p
          className={invite.expired ? "text-xs text-destructive" : "text-xs text-muted-foreground"}
        >
          {invite.expired ? "Link expired" : `Link works until ${formatDate(invite.expiresAt)}`}
        </p>
      </div>
      <div className="flex gap-2">
        <Button
          variant="outline"
          className="h-10"
          disabled={busy}
          onClick={() =>
            run(
              () => api(`/portal/invites/${invite.id}/resend`, { method: "POST" }),
              "Invite sent again.",
            )
          }
        >
          Resend
        </Button>
        <Button
          variant="ghost"
          className="h-10"
          disabled={busy}
          onClick={() =>
            run(
              () => api(`/portal/invites/${invite.id}`, { method: "DELETE" }),
              "Invite cancelled.",
            )
          }
        >
          Cancel
        </Button>
      </div>
    </li>
  );
}

export default function TeamPage() {
  const me = useMe();
  const team = useApi<TeamDto>("/portal/members");
  const [inviting, setInviting] = useState(false);

  return (
    <>
      <PageHeader
        title="Team"
        action={
          <Button size="touch" onClick={() => setInviting(true)}>
            <UserPlus aria-hidden /> Invite
          </Button>
        }
      >
        Everyone with a login for {me.firm?.name}.
      </PageHeader>
      <InviteDialog open={inviting} onOpenChange={setInviting} onDone={team.reload} />

      {team.error ? (
        <ErrorState error={team.error} onRetry={team.reload} />
      ) : !team.data ? (
        <LoadingBlock />
      ) : (
        <div className="grid grid-cols-1 gap-8">
          <section aria-labelledby="members-heading">
            <h2 id="members-heading" className="mb-2 text-sm font-medium text-muted-foreground">
              Members ({team.data.members.length})
            </h2>
            <ul className="divide-y rounded-xl border bg-card">
              {team.data.members.map((member) => (
                <MemberRow
                  key={member.id}
                  member={member}
                  isOwner={me.role === "owner"}
                  onChanged={team.reload}
                />
              ))}
            </ul>
          </section>
          <section aria-labelledby="invites-heading">
            <h2 id="invites-heading" className="mb-2 text-sm font-medium text-muted-foreground">
              Waiting to join ({team.data.invites.length})
            </h2>
            {team.data.invites.length === 0 ? (
              <EmptyState title="No open invites">
                Invite a lawyer or a front-desk colleague and they appear here until they join.
              </EmptyState>
            ) : (
              <ul className="divide-y rounded-xl border bg-card">
                {team.data.invites.map((invite) => (
                  <InviteRow key={invite.id} invite={invite} onChanged={team.reload} />
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </>
  );
}
