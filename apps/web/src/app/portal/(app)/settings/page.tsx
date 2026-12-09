"use client";

import { useApi } from "@/lib/use-api";
import { PageHeader, useMe } from "@/components/app-shell";
import { NotificationPrefs } from "@/components/notification-prefs";
import { LawyerForm, type MyLawyer } from "@/components/lawyer-details";
import { ErrorState, LoadingBlock } from "@/components/states";
import { LawyerStatusBadge } from "@/components/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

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
