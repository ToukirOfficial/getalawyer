"use client";

import { useState } from "react";
import { toast } from "sonner";
import { NOTIFICATION_LABELS, type NotificationPrefDto } from "@gal/shared";
import { api, asApiError } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { ErrorState, LoadingBlock } from "./states";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { Checkbox } from "./ui/checkbox";

function Choice({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-2 text-sm has-data-disabled:cursor-not-allowed has-data-disabled:text-muted-foreground">
      <Checkbox
        className="data-disabled:opacity-50"
        checked={checked}
        disabled={disabled}
        onCheckedChange={(value) => onChange(value)}
      />
      {label}
    </label>
  );
}

/** P-30: which booking emails and push alerts this person gets. Each change saves at once. */
export function NotificationPrefs({ readOnly }: { readOnly: boolean }) {
  const prefs = useApi<NotificationPrefDto[]>("/portal/notification-prefs");
  const [saving, setSaving] = useState(false);
  const [local, setLocal] = useState<NotificationPrefDto[]>();
  const rows = local ?? prefs.data;

  const change = async (next: NotificationPrefDto) => {
    if (!rows) return;
    const all = rows.map((row) => (row.key === next.key ? next : row));
    setLocal(all);
    setSaving(true);
    try {
      const saved = await api<NotificationPrefDto[]>("/portal/notification-prefs", {
        method: "PUT",
        json: {
          prefs: all.map((row) => ({ key: row.key, email: row.email, push: row.push ?? true })),
        },
      });
      setLocal(saved);
      toast.success("Saved.");
    } catch (e) {
      setLocal(undefined);
      toast.error(asApiError(e).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Emails and alerts</CardTitle>
        <CardDescription>
          Choose what you hear about your bookings. Approvals, document reminders, invoices and
          talk-now requests always reach you.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {prefs.error ? (
          <ErrorState error={prefs.error} onRetry={prefs.reload} />
        ) : !rows ? (
          <LoadingBlock rows={3} />
        ) : (
          <ul className="divide-y rounded-xl border">
            {rows.map((row) => {
              const label = NOTIFICATION_LABELS[row.key];
              return (
                <li
                  key={row.key}
                  className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{label.title}</p>
                    <p className="text-sm text-muted-foreground">{label.detail}</p>
                  </div>
                  <div className="flex shrink-0 gap-2" role="group" aria-label={label.title}>
                    <Choice
                      label="Email"
                      checked={row.email}
                      disabled={saving || readOnly}
                      onChange={(email) => void change({ ...row, email })}
                    />
                    {row.push !== null ? (
                      <Choice
                        label="Push alert"
                        checked={row.push}
                        disabled={saving || readOnly}
                        onChange={(push) => void change({ ...row, push })}
                      />
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
