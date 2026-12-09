"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { type AvailabilityDto, type FirmLawyerDto, WEEKDAYS } from "@gal/shared";
import { api, asApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { useFormAction } from "@/lib/use-form";
import { PageHeader, useMe } from "@/components/app-shell";
import { CalendarCard } from "@/components/calendar-card";
import { FormError, SelectField, TextField } from "@/components/form";
import { EmptyState, ErrorState, LoadingBlock } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Block = AvailabilityDto["hours"][number];

/** Every quarter hour of the day, "00:00" to "23:45". */
const TIMES = Array.from({ length: 96 }, (_, i) => {
  const hour = String(Math.floor(i / 4)).padStart(2, "0");
  const minute = String((i % 4) * 15).padStart(2, "0");
  return `${hour}:${minute}`;
});

function TimeSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="h-11 rounded-lg border border-input bg-transparent px-2 text-base tabular-nums outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
    >
      {TIMES.map((time) => (
        <option key={time} value={time}>
          {time}
        </option>
      ))}
    </select>
  );
}

function HoursForm({
  lawyerId,
  hours,
  onSaved,
}: {
  lawyerId: string;
  hours: Block[];
  onSaved: () => void;
}) {
  const form = useFormAction();
  const [blocks, setBlocks] = useState<Block[]>(hours);
  const change = (target: Block, patch: Partial<Block>) =>
    setBlocks(blocks.map((block) => (block === target ? { ...block, ...patch } : block)));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const ok = await form.run(() =>
      api(`/portal/lawyers/${lawyerId}/hours`, { method: "PUT", json: { hours: blocks } }),
    );
    if (ok) {
      toast.success("Saved.");
      onSaved();
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Weekly hours</CardTitle>
        <CardDescription>
          When clients can book appointments. UK time. Add a second block for a lunch break.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <ul className="divide-y">
            {WEEKDAYS.map((day, weekday) => {
              const mine = blocks.filter((block) => block.weekday === weekday);
              return (
                <li key={day} className="flex flex-wrap items-start gap-x-4 gap-y-2 py-3">
                  <p className="w-28 pt-2.5 font-medium">{day}</p>
                  <div className="grid flex-1 gap-2">
                    {mine.length === 0 ? (
                      <p className="pt-2.5 text-sm text-muted-foreground">Not working</p>
                    ) : null}
                    {mine.map((block, index) => (
                      <div key={index} className="flex items-center gap-2">
                        <TimeSelect
                          label={`${day} from`}
                          value={block.start}
                          onChange={(start) => change(block, { start })}
                        />
                        <span className="text-muted-foreground">to</span>
                        <TimeSelect
                          label={`${day} until`}
                          value={block.end}
                          onChange={(end) => change(block, { end })}
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-lg"
                          className="size-11"
                          aria-label={`Remove ${day} ${block.start} to ${block.end}`}
                          onClick={() => setBlocks(blocks.filter((b) => b !== block))}
                        >
                          <Trash2 className="size-4.5" aria-hidden />
                        </Button>
                      </div>
                    ))}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10"
                    disabled={mine.length >= 3}
                    onClick={() =>
                      setBlocks([
                        ...blocks,
                        mine.length === 0
                          ? { weekday, start: "09:00", end: "17:00" }
                          : { weekday, start: "18:00", end: "20:00" },
                      ])
                    }
                  >
                    <Plus aria-hidden /> Add hours
                  </Button>
                </li>
              );
            })}
          </ul>
          <FormError
            message={
              form.error && Object.keys(form.fields).length > 0
                ? Object.values(form.fields)[0]
                : form.error
            }
          />
          <Button type="submit" size="touch" className="w-fit" disabled={form.busy}>
            {form.busy ? "Saving…" : "Save hours"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function TimeOffCard({
  lawyerId,
  timeOff,
  onChanged,
}: {
  lawyerId: string;
  timeOff: AvailabilityDto["timeOff"];
  onChanged: () => void;
}) {
  const form = useFormAction();
  const [removing, setRemoving] = useState<string>();

  async function add(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = event.currentTarget;
    const input = new FormData(target);
    const from = String(input.get("from") ?? "");
    const ok = await form.run(() =>
      api(`/portal/lawyers/${lawyerId}/time-off`, {
        method: "POST",
        // One day off: the last day can be left empty.
        json: { from, to: String(input.get("to") ?? "") || from, note: input.get("note") },
      }),
    );
    if (ok) {
      target.reset();
      onChanged();
    }
  }

  async function remove(id: string) {
    setRemoving(id);
    try {
      await api(`/portal/lawyers/${lawyerId}/time-off/${id}`, { method: "DELETE" });
      onChanged();
    } catch (e) {
      toast.error(asApiError(e).message);
    } finally {
      setRemoving(undefined);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Time off</CardTitle>
        <CardDescription>Whole days when no appointments can be booked.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        {timeOff.length > 0 ? (
          <ul className="divide-y rounded-lg border">
            {timeOff.map((off) => (
              <li key={off.id} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {off.from === off.to
                      ? formatDate(off.from)
                      : `${formatDate(off.from)} to ${formatDate(off.to)}`}
                  </p>
                  {off.note ? <p className="text-sm text-muted-foreground">{off.note}</p> : null}
                </div>
                <Button
                  variant="ghost"
                  size="icon-lg"
                  aria-label={`Remove time off from ${formatDate(off.from)}`}
                  disabled={removing === off.id}
                  onClick={() => remove(off.id)}
                >
                  <Trash2 className="size-4.5" aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No time off planned.</p>
        )}
        <form onSubmit={add} className="grid gap-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="First day" name="from" type="date" error={form.fields.from} />
            <TextField
              label="Last day"
              name="to"
              type="date"
              hint="Leave empty for one day."
              error={form.fields.to}
            />
          </div>
          <TextField
            label="Note"
            name="note"
            maxLength={100}
            hint="Optional. Only your firm sees it."
            error={form.fields.note}
          />
          <FormError message={form.error} />
          <Button
            type="submit"
            variant="outline"
            size="touch"
            className="w-fit"
            disabled={form.busy}
          >
            {form.busy ? "Adding…" : "Add time off"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function LawyerAvailability({ lawyerId }: { lawyerId: string }) {
  const availability = useApi<AvailabilityDto>(`/portal/lawyers/${lawyerId}/availability`);
  if (availability.error) {
    return <ErrorState error={availability.error} onRetry={availability.reload} />;
  }
  if (!availability.data) return <LoadingBlock />;
  return (
    <div className="grid max-w-2xl gap-6">
      <HoursForm
        // Start again from what was saved whenever it is loaded afresh.
        key={JSON.stringify(availability.data.hours)}
        lawyerId={lawyerId}
        hours={availability.data.hours}
        onSaved={availability.reload}
      />
      <TimeOffCard
        lawyerId={lawyerId}
        timeOff={availability.data.timeOff}
        onChanged={availability.reload}
      />
    </div>
  );
}

export default function AvailabilityPage() {
  const me = useMe();
  const lawyers = useApi<FirmLawyerDto[]>("/portal/lawyers");
  const [picked, setPicked] = useState<string>();
  const lawyerId = picked ?? lawyers.data?.[0]?.id;

  return (
    <>
      <PageHeader title="Availability">
        {me.role === "lawyer"
          ? "Your working hours and time off."
          : "Working hours and time off for each lawyer."}
      </PageHeader>
      {lawyers.error ? (
        <ErrorState error={lawyers.error} onRetry={lawyers.reload} />
      ) : !lawyers.data ? (
        <LoadingBlock />
      ) : !lawyerId ? (
        <EmptyState title="No lawyers yet">
          {me.role === "lawyer"
            ? "Add your lawyer details under Settings first."
            : "Invite a lawyer under Team, then set their hours here."}
        </EmptyState>
      ) : (
        <div className="grid gap-6">
          {lawyers.data.length > 1 ? (
            <div className="max-w-xs">
              <SelectField
                label="Lawyer"
                value={lawyerId}
                onChange={(event) => setPicked(event.target.value)}
              >
                {lawyers.data.map((lawyer) => (
                  <option key={lawyer.id} value={lawyer.id}>
                    {lawyer.name}
                  </option>
                ))}
              </SelectField>
            </div>
          ) : null}
          <LawyerAvailability key={lawyerId} lawyerId={lawyerId} />
          <div className="max-w-2xl">
            <CalendarCard
              key={`calendar-${lawyerId}`}
              lawyerId={lawyerId}
              lawyerName={
                lawyers.data.find((lawyer) => lawyer.id === lawyerId)?.name ?? "The lawyer"
              }
              isMe={lawyerId === me.lawyer?.id}
              readOnly={Boolean(me.viewing)}
            />
          </div>
        </div>
      )}
    </>
  );
}
