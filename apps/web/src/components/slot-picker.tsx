"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { SlotDto } from "@gal/shared";
import { formatShortDay, formatTime, shiftDay, ukDay } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";
import { ErrorState, LoadingBlock } from "./states";
import { Button } from "./ui/button";

const WEEK = 7;
/** How far ahead the weeks go. The API still decides what is really free. */
const LAST_WEEK = 9;

/** C-18: a week of days, and the free times of the chosen day, in UK time. */
export function SlotPicker({
  slug,
  serviceId,
  lawyerId,
  value,
  onPick,
}: {
  slug: string;
  serviceId: string;
  lawyerId: string | undefined;
  value: SlotDto | undefined;
  onPick: (slot: SlotDto) => void;
}) {
  const [week, setWeek] = useState(0);
  const [today] = useState(() => ukDay(new Date()));
  const first = shiftDay(today, week * WEEK);
  const query = new URLSearchParams({
    serviceId,
    from: first,
    days: String(WEEK),
    ...(lawyerId ? { lawyerId } : {}),
  });
  const slots = useApi<SlotDto[]>(`/public/firms/${slug}/slots?${query}`);
  const [picked, setPicked] = useState<string>();

  const days = Array.from({ length: WEEK }, (_, index) => shiftDay(first, index));
  const byDay = new Map<string, SlotDto[]>(days.map((day) => [day, []]));
  for (const slot of slots.data ?? []) byDay.get(ukDay(slot.start))?.push(slot);
  const firstFree = days.find((day) => (byDay.get(day)?.length ?? 0) > 0);
  const day = picked && byDay.has(picked) ? picked : firstFree;
  const times = day ? (byDay.get(day) ?? []) : [];

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="outline"
          className="h-11"
          disabled={week === 0}
          onClick={() => setWeek(week - 1)}
        >
          <ChevronLeft aria-hidden /> Earlier
        </Button>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {formatShortDay(first).date} to {formatShortDay(days[WEEK - 1]!).date}
        </p>
        <Button
          variant="outline"
          className="h-11"
          disabled={week >= LAST_WEEK}
          onClick={() => setWeek(week + 1)}
        >
          Later <ChevronRight aria-hidden />
        </Button>
      </div>

      {slots.error ? (
        <ErrorState error={slots.error} onRetry={slots.reload} />
      ) : !slots.data ? (
        <LoadingBlock rows={3} />
      ) : (
        <>
          <div role="tablist" aria-label="Day" className="grid grid-cols-7 gap-1.5">
            {days.map((one) => {
              const count = byDay.get(one)?.length ?? 0;
              const label = formatShortDay(one);
              const selected = one === day;
              return (
                <button
                  key={one}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  disabled={count === 0}
                  onClick={() => setPicked(one)}
                  className={cn(
                    "grid min-h-14 place-items-center rounded-xl border px-1 py-1.5 text-center outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                    selected
                      ? "border-primary bg-primary text-primary-foreground"
                      : count === 0
                        ? "border-dashed text-muted-foreground/60"
                        : "bg-card hover:border-primary/60",
                  )}
                >
                  <span className="text-xs">{label.weekday}</span>
                  <span className="text-sm font-semibold">{label.date}</span>
                </button>
              );
            })}
          </div>

          {times.length === 0 ? (
            <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
              No free times this week.{" "}
              {week < LAST_WEEK ? "Try a later week." : "Please call the firm."}
            </p>
          ) : (
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
              {times.map((slot) => {
                const selected = value?.start === slot.start;
                return (
                  <li key={slot.start}>
                    <button
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onPick(slot)}
                      className={cn(
                        "h-11 w-full rounded-lg border text-sm font-medium tabular-nums outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                        selected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "bg-card hover:border-primary/60",
                      )}
                    >
                      {formatTime(slot.start)}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-sm text-muted-foreground">All times are UK time.</p>
        </>
      )}
    </div>
  );
}
