"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarCheck2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import {
  CALENDAR_PROVIDER_LABELS,
  CALENDAR_PROVIDERS,
  type CalendarProvider,
  type CalendarStatusDto,
  type LawyerCalendarDto,
} from "@gal/shared";
import { api, asApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { ErrorState, LoadingBlock } from "./states";
import { Button } from "./ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card";

const RESULTS: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Calendar linked. Busy times are read within a few minutes." },
  cancelled: { ok: false, text: "Linking was cancelled. Nothing was changed." },
  expired: { ok: false, text: "That took too long. Please try linking again." },
  error: { ok: false, text: "The calendar could not be linked. Please try again." },
};

/** Shows the outcome once after Google or Microsoft send the lawyer back. */
function useLinkResult() {
  const router = useRouter();
  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get("calendar");
    if (!result) return;
    const message = RESULTS[result];
    if (message) {
      if (message.ok) toast.success(message.text);
      else toast.error(message.text);
    }
    router.replace("/portal/availability");
  }, [router]);
}

function Linked({
  provider,
  accountEmail,
  syncedAt,
  lastError,
  onUnlink,
  busy,
  readOnly,
}: {
  provider: CalendarProvider;
  accountEmail: string | null;
  syncedAt: string | null;
  lastError: string | null;
  onUnlink: () => void;
  busy: boolean;
  readOnly: boolean;
}) {
  return (
    <div className="grid gap-3">
      <div className="flex items-start gap-3 rounded-xl border p-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
          <CalendarCheck2 className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-medium">{CALENDAR_PROVIDER_LABELS[provider]}</p>
          {accountEmail ? (
            <p className="truncate text-sm text-muted-foreground">{accountEmail}</p>
          ) : null}
          <p className="text-sm text-muted-foreground">
            {syncedAt ? `Busy times read ${formatDateTime(syncedAt)}` : "Reading busy times…"}
          </p>
        </div>
      </div>
      {lastError ? (
        <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {lastError}
        </p>
      ) : null}
      {readOnly ? null : (
        <Button variant="outline" size="touch" className="w-fit" onClick={onUnlink} disabled={busy}>
          {busy ? "Unlinking…" : "Unlink calendar"}
        </Button>
      )}
    </div>
  );
}

/** P-13: link Google or Outlook. Busy times block slots; new bookings are added to it. */
export function CalendarCard({
  lawyerId,
  lawyerName,
  isMe,
  readOnly,
}: {
  lawyerId: string;
  lawyerName: string;
  isMe: boolean;
  readOnly: boolean;
}) {
  useLinkResult();
  const own = useApi<CalendarStatusDto>(isMe ? "/portal/calendar" : null);
  const team = useApi<LawyerCalendarDto[]>(isMe ? null : "/portal/calendar/team");
  const [busy, setBusy] = useState(false);
  const state = isMe ? own : team;

  const link = async (provider: CalendarProvider) => {
    setBusy(true);
    try {
      const { url } = await api<{ url: string }>(`/portal/calendar/${provider}/connect`, {
        method: "POST",
      });
      window.location.assign(url);
    } catch (e) {
      toast.error(asApiError(e).message);
      setBusy(false);
    }
  };
  const unlink = async () => {
    setBusy(true);
    try {
      await api(`/portal/calendar/${lawyerId}`, { method: "DELETE" });
      toast.success("Calendar unlinked.");
      state.reload();
    } catch (e) {
      toast.error(asApiError(e).message);
    } finally {
      setBusy(false);
    }
  };

  let body: React.ReactNode;
  if (state.error) body = <ErrorState error={state.error} onRetry={state.reload} />;
  else if (isMe && own.data) {
    const connection = own.data.connection;
    body = connection ? (
      <Linked {...connection} onUnlink={unlink} busy={busy} readOnly={readOnly} />
    ) : (
      <div className="grid gap-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          {CALENDAR_PROVIDERS.map((provider) => (
            <Button
              key={provider}
              variant="outline"
              size="touch"
              disabled={busy || readOnly}
              onClick={() => void link(provider)}
            >
              Link {CALENDAR_PROVIDER_LABELS[provider]}
            </Button>
          ))}
        </div>
        {own.data.standIn ? (
          <p className="text-sm text-muted-foreground">
            Test mode: no Google or Microsoft keys are set on this machine, so linking adds a test
            calendar that is busy 12:00 to 13:00 on weekdays.
          </p>
        ) : null}
      </div>
    );
  } else if (!isMe && team.data) {
    const row = team.data.find((entry) => entry.lawyerId === lawyerId);
    body = row?.provider ? (
      <Linked
        provider={row.provider}
        accountEmail={null}
        syncedAt={row.syncedAt}
        lastError={row.lastError}
        onUnlink={unlink}
        busy={busy}
        readOnly={readOnly}
      />
    ) : (
      <p className="text-sm text-muted-foreground">
        No calendar linked. {lawyerName} links their own calendar from this page when they log in.
      </p>
    );
  } else body = <LoadingBlock rows={2} />;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Calendar</CardTitle>
        <CardDescription>
          Busy times in the linked calendar are not offered to clients, and each new booking is
          added to it.
        </CardDescription>
      </CardHeader>
      <CardContent>{body}</CardContent>
    </Card>
  );
}
