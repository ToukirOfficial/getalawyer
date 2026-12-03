"use client";

import { toast } from "sonner";
import { type SettingKey, SETTING_KEYS, SETTINGS, type SettingsDto } from "@gal/shared";
import { api } from "@/lib/api";
import { toPence } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { useFormAction } from "@/lib/use-form";
import { PageHeader, useMe } from "@/components/app-shell";
import { FormError, TextField } from "@/components/form";
import { ErrorState, LoadingBlock } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const GROUPS: { title: string; text: string; keys: SettingKey[] }[] = [
  {
    title: "Fees",
    text: "What a firm pays us. A change applies to bookings made from now on.",
    keys: ["feePercent", "feeMinimumPence", "processingFeePence"],
  },
  {
    title: "Price limits",
    text: "Every service price and talk-now price must sit between these.",
    keys: ["priceMinPence", "priceMaxPence"],
  },
  {
    title: "Timers",
    text: "How long each step waits before the system moves on.",
    keys: ["acceptSeconds", "joinMinutes", "noShowMinutes", "outcomeHours"],
  },
];

const isMoney = (key: SettingKey) => SETTINGS[key].unit === "£";

function SettingsForm({
  settings,
  canEdit,
  onSaved,
}: {
  settings: SettingsDto;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const form = useFormAction();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = new FormData(event.currentTarget);
    const json = Object.fromEntries(
      SETTING_KEYS.map((key) => {
        const text = String(input.get(key) ?? "").trim();
        return [key, isMoney(key) ? toPence(text) : /^\d+$/.test(text) ? Number(text) : null];
      }),
    );
    const ok = await form.run(() => api("/admin/settings", { method: "PUT", json }));
    if (ok) {
      toast.success("Saved.");
      onSaved();
    }
  }

  return (
    <form onSubmit={submit} className="grid max-w-2xl gap-6" noValidate>
      {GROUPS.map((group) => (
        <Card key={group.title}>
          <CardHeader>
            <CardTitle>{group.title}</CardTitle>
            <CardDescription>{group.text}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            {group.keys.map((key) => {
              const setting = SETTINGS[key];
              return (
                <TextField
                  key={key}
                  label={`${setting.label} (${setting.unit})`}
                  name={key}
                  inputMode={isMoney(key) ? "decimal" : "numeric"}
                  defaultValue={isMoney(key) ? settings[key] / 100 : settings[key]}
                  readOnly={!canEdit}
                  error={form.fields[key]}
                />
              );
            })}
          </CardContent>
        </Card>
      ))}
      <FormError message={form.error} />
      {canEdit ? (
        <Button type="submit" size="touch" className="w-fit" disabled={form.busy}>
          {form.busy ? "Saving…" : "Save settings"}
        </Button>
      ) : (
        <p className="text-sm text-muted-foreground">Only a platform admin can change these.</p>
      )}
    </form>
  );
}

export default function SettingsPage() {
  const me = useMe();
  const settings = useApi<SettingsDto>("/admin/settings");
  return (
    <>
      <PageHeader title="Settings">
        Fees, price limits and timers for the whole platform.
      </PageHeader>
      {settings.error ? (
        <ErrorState error={settings.error} onRetry={settings.reload} />
      ) : !settings.data ? (
        <LoadingBlock />
      ) : (
        <SettingsForm
          key={JSON.stringify(settings.data)}
          settings={settings.data}
          canEdit={me.role === "platform_admin"}
          onSaved={settings.reload}
        />
      )}
    </>
  );
}
