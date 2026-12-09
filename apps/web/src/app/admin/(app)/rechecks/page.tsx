"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { CHECKERS, RECHECK_OVERDUE_DAYS, type RecheckDto, type Role } from "@gal/shared";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { type AdminAction, ActionDialog } from "@/components/action-dialog";
import { PageHeader, useMe } from "@/components/app-shell";
import { RegisterTicksDialog } from "@/components/checklist";
import { RegisterLink } from "@/components/register-link";
import { EmptyState, ErrorState, LoadingBlock } from "@/components/states";
import { Pill } from "@/components/status-badge";
import { Button } from "@/components/ui/button";

/** PRD W11: register re-checks that are due, oldest first. */
export default function RechecksPage() {
  const me = useMe();
  const list = useApi<RecheckDto[]>("/admin/rechecks");
  const [passing, setPassing] = useState<RecheckDto>();
  const [action, setAction] = useState<AdminAction>();
  const canAct = (CHECKERS as readonly Role[]).includes(me.role);

  return (
    <>
      <PageHeader title="Re-checks">
        Look at the register again for each account below. Pass it if nothing has changed. Fail it
        and the account is suspended. Red means more than {RECHECK_OVERDUE_DAYS} days late.
      </PageHeader>
      {list.error ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : !list.data ? (
        <LoadingBlock />
      ) : list.data.length === 0 ? (
        <EmptyState title="No re-checks due">New ones appear here on their due date.</EmptyState>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {list.data.map((item) => {
            const name = item.lawyer ? item.lawyer.name : item.firm.name;
            return (
              <li
                key={item.id}
                className="grid gap-3 px-4 py-4 sm:grid-cols-[1fr_auto] sm:items-center"
              >
                <div className="grid min-w-0 gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={
                        item.lawyer
                          ? `/admin/lawyers/${item.lawyer.id}`
                          : `/admin/firms/${item.firm.id}`
                      }
                      className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline"
                    >
                      {name}
                    </Link>
                    {item.overdue ? <Pill label="Overdue" tone="bad" /> : null}
                  </div>
                  <p
                    className={
                      item.overdue ? "text-sm text-destructive" : "text-sm text-muted-foreground"
                    }
                  >
                    {item.lawyer ? `${item.firm.name} · ` : ""}Due {formatDate(item.dueOn)}
                  </p>
                  <RegisterLink register={item.register} className="text-sm" />
                </div>
                {canAct ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="touch"
                      onClick={() =>
                        setAction({
                          title: `Fail the re-check for ${name}?`,
                          description:
                            "The account is suspended at once and told the reason by email. It goes back live when the problem is fixed.",
                          confirmLabel: "Fail and suspend",
                          destructive: true,
                          reason: true,
                          reasonHint: "What the register shows. The account reads this.",
                          done: "Re-check failed. The account is suspended.",
                          run: ({ reason }) =>
                            api(`/admin/rechecks/${item.id}/fail`, {
                              method: "POST",
                              json: { reason },
                            }),
                        })
                      }
                    >
                      Fail
                    </Button>
                    <Button size="touch" onClick={() => setPassing(item)}>
                      Pass
                    </Button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <RegisterTicksDialog
        open={passing !== undefined}
        title={passing ? `Re-check ${passing.lawyer?.name ?? passing.firm.name}` : "Re-check"}
        ticks={passing?.registerTicks ?? []}
        submitLabel="Pass re-check"
        onClose={() => setPassing(undefined)}
        run={async (items) => {
          if (!passing) return;
          await api(`/admin/rechecks/${passing.id}/pass`, { method: "POST", json: { items } });
          toast.success("Re-check passed.");
          list.reload();
        }}
      />
      <ActionDialog action={action} onClose={() => setAction(undefined)} onDone={list.reload} />
    </>
  );
}
