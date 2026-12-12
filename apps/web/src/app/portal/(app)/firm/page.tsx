"use client";

import { REGULATOR_SHORT } from "@gal/shared";
import type { FirmProfileDto } from "@gal/shared";
import { useApi } from "@/lib/use-api";
import { PageHeader } from "@/components/app-shell";
import { FirmProfileForm, OfficesAreasForm } from "@/components/firm-forms";
import { ErrorState, LoadingBlock } from "@/components/states";
import { FirmStatusBadge } from "@/components/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function FirmPage() {
  const firm = useApi<FirmProfileDto>("/portal/firm");

  return (
    <>
      <PageHeader title="Firm profile">What clients see on your firm&apos;s page.</PageHeader>
      {firm.error ? (
        <ErrorState error={firm.error} onRetry={firm.reload} />
      ) : !firm.data ? (
        <LoadingBlock />
      ) : (
        <div className="grid gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2">
                {firm.data.name} <FirmStatusBadge status={firm.data.status} />
              </CardTitle>
              <CardDescription>
                {REGULATOR_SHORT[firm.data.register.regulator]} number {firm.data.register.number}.
                {firm.data.register.regulator === "sra"
                  ? " The name comes from the SRA register; contact us to change it."
                  : " To change the name or number, contact us."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FirmProfileForm firm={firm.data} onSaved={firm.reload} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Offices and areas of law</CardTitle>
              <CardDescription>
                Clients search by place and by area, so keep both up to date.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <OfficesAreasForm
                key={firm.data.offices.map((office) => office.id).join()}
                firm={firm.data}
                onSaved={firm.reload}
              />
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}
