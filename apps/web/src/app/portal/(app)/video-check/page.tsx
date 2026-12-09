"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarPlus, Video } from "lucide-react";
import { toast } from "sonner";
import { type PortalVideoCheckDto, VIDEO_CHECK_MINUTES } from "@gal/shared";
import { api } from "@/lib/api";
import { formatDayTime, formatShortDay, formatTime, ukDay } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { useFormAction } from "@/lib/use-form";
import { PageHeader } from "@/components/app-shell";
import { FormError } from "@/components/form";
import { ErrorState, LoadingBlock } from "@/components/states";
import { Pill } from "@/components/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type Slot = PortalVideoCheckDto["slots"][number];

/** P-40: the free times, one day at a time, and one button to book. */
function TimePicker({
  slots,
  rebook,
  onBooked,
}: {
  slots: Slot[];
  rebook: boolean;
  onBooked: () => void;
}) {
  const days = [...new Set(slots.map((slot) => ukDay(slot.start)))];
  const [day, setDay] = useState(days[0]);
  const [picked, setPicked] = useState<string>();
  const form = useFormAction();
  const times = slots.filter((slot) => ukDay(slot.start) === day);

  async function book() {
    if (!picked) return form.setError("Pick a time first.");
    const ok = await form.run(() =>
      api("/portal/video-check", { method: "POST", json: { start: picked } }),
    );
    if (ok) {
      toast.success(rebook ? "Your video check has moved." : "Your video check is booked.");
      setPicked(undefined);
      onBooked();
    }
  }

  return (
    <div className="grid gap-4">
      <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Day">
        {days.map((value) => {
          const label = formatShortDay(value);
          return (
            <Button
              key={value}
              type="button"
              variant={value === day ? "default" : "outline"}
              className="h-11 shrink-0"
              aria-pressed={value === day}
              onClick={() => {
                setDay(value);
                setPicked(undefined);
              }}
            >
              {label.weekday} {label.date}
            </Button>
          );
        })}
      </div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5" role="group" aria-label="Time">
        {times.map((slot) => (
          <Button
            key={slot.start}
            type="button"
            variant="outline"
            aria-pressed={picked === slot.start}
            className={cn(
              "h-11 tabular-nums",
              picked === slot.start && "border-primary bg-primary/10 text-foreground",
            )}
            onClick={() => setPicked(slot.start)}
          >
            {formatTime(slot.start)}
          </Button>
        ))}
      </div>
      <FormError message={form.fields.start ?? form.error} />
      <Button
        size="touch"
        variant={rebook ? "outline" : "default"}
        className="w-full sm:w-fit"
        disabled={form.busy}
        onClick={book}
      >
        {form.busy
          ? "Booking…"
          : picked
            ? `${rebook ? "Move to" : "Book"} ${formatDayTime(picked)}`
            : rebook
              ? "Move my video check"
              : "Book my video check"}
      </Button>
    </div>
  );
}

export default function VideoCheckPage() {
  const state = useApi<PortalVideoCheckDto>("/portal/video-check");
  const data = state.data;

  return (
    <>
      <PageHeader title="Video check">
        A {VIDEO_CHECK_MINUTES}-minute video call with one of our verifiers. Have your photo ID
        ready. Nothing from the call is recorded.
      </PageHeader>
      {state.error ? (
        <ErrorState error={state.error} onRetry={state.reload} />
      ) : !data ? (
        <LoadingBlock rows={3} />
      ) : (
        <div className="grid max-w-2xl gap-6">
          {data.current ? (
            <Card>
              <CardHeader>
                <CardDescription>
                  {data.current.status === "done" ? "Done" : "Booked"}
                </CardDescription>
                <CardTitle className="flex flex-wrap items-center gap-2">
                  {formatDayTime(data.current.startsAt)}
                  {data.current.status === "done" ? <Pill label="Done" tone="good" /> : null}
                </CardTitle>
              </CardHeader>
              {data.current.status === "booked" ? (
                <CardContent className="grid gap-3 text-sm">
                  <p className="text-muted-foreground">
                    With {data.current.verifierName}. The call opens a few minutes before the start.
                    Use a phone or laptop with a camera.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href="/portal/video-check/call"
                      className={buttonVariants({ size: "touch" })}
                    >
                      <Video aria-hidden />
                      Join the call
                    </Link>
                    <a
                      href="/api/portal/video-check/calendar.ics"
                      className={buttonVariants({ variant: "outline", size: "touch" })}
                    >
                      <CalendarPlus aria-hidden />
                      Add to calendar
                    </a>
                  </div>
                </CardContent>
              ) : null}
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>{data.current ? "Change the time" : "Pick a time"}</CardTitle>
              <CardDescription>
                {data.reason ??
                  (data.current
                    ? "You can change the time once. UK time."
                    : "Times in the next two weeks. UK time.")}
              </CardDescription>
            </CardHeader>
            {data.slots.length > 0 ? (
              <CardContent>
                <TimePicker
                  key={data.current?.startsAt ?? "new"}
                  slots={data.slots.filter((slot) => slot.start !== data.current?.startsAt)}
                  rebook={data.current !== null}
                  onBooked={state.reload}
                />
              </CardContent>
            ) : null}
          </Card>
        </div>
      )}
    </>
  );
}
