"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { WEEKDAYS } from "@gal/shared";
import { api } from "@/lib/api";
import { useFormAction } from "@/lib/use-form";
import { FormError } from "./form";
import { Button } from "./ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card";

export type Block = { weekday: number; start: string; end: string };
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

/** A working week in UK time, saved in one go to `path`. */
export function HoursForm({
  path,
  hours,
  description,
  onSaved,
}: {
  path: string;
  hours: Block[];
  description: string;
  onSaved: () => void;
}) {
  const form = useFormAction();
  const [blocks, setBlocks] = useState<Block[]>(hours);
  const change = (target: Block, patch: Partial<Block>) =>
    setBlocks(blocks.map((block) => (block === target ? { ...block, ...patch } : block)));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const ok = await form.run(() => api(path, { method: "PUT", json: { hours: blocks } }));
    if (ok) {
      toast.success("Saved.");
      onSaved();
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Weekly hours</CardTitle>
        <CardDescription>{description}</CardDescription>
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
                    className="h-11"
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
