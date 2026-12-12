"use client";

import { useState } from "react";
import { toast } from "sonner";
import type { BookingSettingsDto, TalkNowPricesDto } from "@gal/shared";
import { api } from "@/lib/api";
import { formatPounds, toPence } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { useFormAction } from "@/lib/use-form";
import { PageHeader } from "@/components/app-shell";
import { FormError, TextField, TickField } from "@/components/form";
import { ErrorState, LoadingBlock } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

function PricesForm({ data, onSaved }: { data: TalkNowPricesDto; onSaved: () => void }) {
  const form = useFormAction();
  const [rows, setRows] = useState(
    data.prices.map((price) => ({
      minutes: price.minutes,
      enabled: price.enabled,
      price: price.pricePence > 0 ? String(price.pricePence / 100) : "",
    })),
  );
  const change = (index: number, patch: Partial<(typeof rows)[number]>) =>
    setRows(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const ok = await form.run(() =>
      api("/portal/talk-now-prices", {
        method: "PUT",
        json: {
          prices: rows.map((row) => ({
            minutes: row.minutes,
            enabled: row.enabled,
            // A block that is off may be left empty.
            pricePence: toPence(row.price) ?? (row.enabled ? null : 0),
          })),
        },
      }),
    );
    if (ok) {
      toast.success("Saved.");
      onSaved();
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Talk-now prices</CardTitle>
        <CardDescription>
          What a client pays to talk to one of your lawyers straight away. The same for every lawyer
          in the firm. Between {formatPounds(data.limits.minPence)} and{" "}
          {formatPounds(data.limits.maxPence)}.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-4" noValidate>
          {rows.map((row, index) => (
            <div key={row.minutes} className="grid items-start gap-2 sm:grid-cols-2">
              <TickField
                checked={row.enabled}
                onChange={(event) => change(index, { enabled: event.target.checked })}
              >
                Offer <strong>{row.minutes} minutes</strong>
              </TickField>
              <TextField
                label={`Price for ${row.minutes} minutes (£)`}
                inputMode="decimal"
                value={row.price}
                disabled={!row.enabled}
                onChange={(event) => change(index, { price: event.target.value })}
                error={form.fields[`prices.${index}.pricePence`]}
              />
            </div>
          ))}
          <FormError message={form.error} />
          <Button type="submit" size="touch" className="w-fit" disabled={form.busy}>
            {form.busy ? "Saving…" : "Save prices"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function BookingSettingsForm({ data, onSaved }: { data: BookingSettingsDto; onSaved: () => void }) {
  const form = useFormAction();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = new FormData(event.currentTarget);
    const number = (name: string) => {
      const value = String(input.get(name) ?? "").trim();
      return /^\d+$/.test(value) ? Number(value) : null;
    };
    const ok = await form.run(() =>
      api("/portal/booking-settings", {
        method: "PATCH",
        json: {
          cutoffHours: number("cutoffHours"),
          bufferMinutes: number("bufferMinutes"),
          windowDays: number("windowDays"),
          minNoticeHours: number("minNoticeHours"),
        },
      }),
    );
    if (ok) {
      toast.success("Saved.");
      onSaved();
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Booking settings</CardTitle>
        <CardDescription>Rules for appointments booked ahead of time.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Free cancellation until (hours before)"
              name="cutoffHours"
              inputMode="numeric"
              defaultValue={data.cutoffHours}
              hint="2 to 48 hours. After this the client is not refunded."
              error={form.fields.cutoffHours}
            />
            <TextField
              label="Gap between appointments (minutes)"
              name="bufferMinutes"
              inputMode="numeric"
              defaultValue={data.bufferMinutes}
              hint="0 to 120, in steps of 5."
              error={form.fields.bufferMinutes}
            />
            <TextField
              label="How far ahead clients can book (days)"
              name="windowDays"
              inputMode="numeric"
              defaultValue={data.windowDays}
              hint="1 to 365 days."
              error={form.fields.windowDays}
            />
            <TextField
              label="Shortest notice (hours)"
              name="minNoticeHours"
              inputMode="numeric"
              defaultValue={data.minNoticeHours}
              hint="The soonest a new appointment can start."
              error={form.fields.minNoticeHours}
            />
          </div>
          <FormError message={form.error} />
          <Button type="submit" size="touch" className="w-fit" disabled={form.busy}>
            {form.busy ? "Saving…" : "Save settings"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export default function TalkNowPricesPage() {
  const prices = useApi<TalkNowPricesDto>("/portal/talk-now-prices");
  const settings = useApi<BookingSettingsDto>("/portal/booking-settings");
  const error = prices.error ?? settings.error;

  return (
    <>
      <PageHeader title="Prices and booking rules">
        Talk-now prices, and the rules for appointments.
      </PageHeader>
      {error ? (
        <ErrorState
          error={error}
          onRetry={() => {
            prices.reload();
            settings.reload();
          }}
        />
      ) : !prices.data || !settings.data ? (
        <LoadingBlock />
      ) : (
        <div className="grid max-w-2xl gap-6">
          <PricesForm data={prices.data} onSaved={prices.reload} />
          <BookingSettingsForm data={settings.data} onSaved={settings.reload} />
        </div>
      )}
    </>
  );
}
