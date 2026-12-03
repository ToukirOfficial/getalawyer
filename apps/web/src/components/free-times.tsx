"use client";

import { useState } from "react";
import type { SlotDto } from "@gal/shared";
import { formatDayTime } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { Button } from "./ui/button";

const day = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  weekday: "long",
  day: "numeric",
  month: "long",
});
const time = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  hour: "2-digit",
  minute: "2-digit",
});

function Times({ slug, serviceId }: { slug: string; serviceId: string }) {
  const slots = useApi<SlotDto[]>(`/public/firms/${slug}/slots?serviceId=${serviceId}&days=14`);
  if (slots.error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        The free times could not be loaded.{" "}
        <button type="button" className="underline" onClick={slots.reload}>
          Try again
        </button>
      </p>
    );
  }
  if (!slots.data) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading free times…
      </p>
    );
  }
  if (slots.data.length === 0) {
    return <p className="text-sm text-muted-foreground">No free times in the next two weeks.</p>;
  }
  // The first three days that have a free time, a handful of times each.
  const days = new Map<string, SlotDto[]>();
  for (const slot of slots.data) {
    const key = day.format(new Date(slot.start));
    if (!days.has(key) && days.size === 3) break;
    days.set(key, [...(days.get(key) ?? []), slot]);
  }
  return (
    <div className="grid gap-3">
      <p className="text-sm">
        Next free: <strong>{formatDayTime(slots.data[0]!.start)}</strong> (UK time)
      </p>
      {[...days].map(([label, list]) => (
        <div key={label}>
          <p className="text-sm font-medium">{label}</p>
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {list.slice(0, 8).map((slot) => (
              <li
                key={slot.start}
                className="rounded-lg border bg-background px-2.5 py-1 text-sm tabular-nums"
              >
                {time.format(new Date(slot.start))}
              </li>
            ))}
            {list.length > 8 ? (
              <li className="px-1 py-1 text-sm text-muted-foreground">+{list.length - 8} more</li>
            ) : null}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** Shows a service's next free times when asked (C-09). */
export function FreeTimes({ slug, serviceId }: { slug: string; serviceId: string }) {
  const [open, setOpen] = useState(false);
  return open ? (
    <Times slug={slug} serviceId={serviceId} />
  ) : (
    <Button variant="outline" className="h-10 w-fit" onClick={() => setOpen(true)}>
      See free times
    </Button>
  );
}
