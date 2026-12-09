"use client";

import { useState } from "react";
import { toast } from "sonner";
import type { IaaCategory, LawyerStatus, Regulator } from "@gal/shared";
import { api, asApiError } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { PageHeader, useMe } from "@/components/app-shell";
import { FormError } from "@/components/form";
import { NotificationPrefs } from "@/components/notification-prefs";
import {
  type LawyerChoices,
  LawyerDetailsFields,
  tooBig,
  withChoices,
} from "@/components/lawyer-details";
import { ErrorState, LoadingBlock } from "@/components/states";
import { LawyerStatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface MyLawyer {
  id: string;
  status: LawyerStatus;
  regulator: Regulator;
  regulatorNumber: string;
  iaaLevel: number | null;
  iaaCategories: IaaCategory[];
  publicAccess: boolean;
  languages: string[];
  areaIds: string[];
  photoFileId: string | null;
  certificateExpiry: string | null;
}

function LawyerForm({
  current,
  onSaved,
  lockedRegulator,
}: {
  current: MyLawyer | null;
  onSaved: () => void;
  lockedRegulator?: Regulator;
}) {
  const [choices, setChoices] = useState<LawyerChoices>({
    areaIds: current?.areaIds ?? [],
    languages: current?.languages ?? ["English"],
    iaaCategories: current?.iaaCategories ?? [],
  });
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const big = tooBig(form);
    if (big) return setError(big);
    setBusy(true);
    setError(undefined);
    setFields({});
    try {
      await api("/portal/me/lawyer", { method: "PUT", body: withChoices(form, choices) });
      toast.success("Saved.");
      onSaved();
    } catch (e) {
      const err = asApiError(e);
      setFields(err.fields);
      setError(Object.keys(err.fields).length ? "Some fields need fixing." : err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid max-w-xl gap-4" noValidate>
      <LawyerDetailsFields
        choices={choices}
        onChoices={setChoices}
        defaults={current ?? {}}
        filesRequired={!current}
        errors={fields}
        lockedRegulator={lockedRegulator}
      />
      <FormError message={error} />
      <Button type="submit" size="touch" className="w-fit" disabled={busy}>
        {busy ? "Saving…" : current ? "Save changes" : "Add my lawyer details"}
      </Button>
    </form>
  );
}

export default function SettingsPage() {
  const me = useMe();
  const lawyer = useApi<MyLawyer | null>("/portal/me/lawyer");

  return (
    <>
      <PageHeader title="Settings">{me.email}</PageHeader>
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            Your lawyer details
            {lawyer.data ? <LawyerStatusBadge status={lawyer.data.status} /> : null}
          </CardTitle>
          <CardDescription>
            {lawyer.data
              ? "A new certificate or a changed number is checked again before you can take calls."
              : "Only needed if you give advice yourself, for example as a sole practitioner."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {lawyer.error ? (
            <ErrorState error={lawyer.error} onRetry={lawyer.reload} />
          ) : lawyer.loading && lawyer.data === undefined ? (
            <LoadingBlock rows={3} />
          ) : (
            <LawyerForm
              key={lawyer.data?.id ?? "new"}
              current={lawyer.data ?? null}
              onSaved={lawyer.reload}
              lockedRegulator={
                me.firm?.accountType === "individual" ? me.firm.regulator : undefined
              }
            />
          )}
        </CardContent>
      </Card>
      <div className="mt-6">
        <NotificationPrefs readOnly={Boolean(me.viewing)} />
      </div>
    </>
  );
}
