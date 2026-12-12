"use client";

import Link from "next/link";
import { CalendarPlus } from "lucide-react";
import { VIDEO_CHECK_MINUTES, type VideoCheckDto } from "@gal/shared";
import { formatDayTime } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { PageHeader } from "@/components/app-shell";
import { type Block, HoursForm } from "@/components/hours-form";
import { ErrorState, LoadingBlock } from "@/components/states";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** A-24: when this verifier can take video checks, and the ones booked with them. */
export default function StaffAvailabilityPage() {
  const hours = useApi<{ hours: Block[] }>("/admin/availability");
  const checks = useApi<VideoCheckDto[]>("/admin/video-checks");

  return (
    <>
      <PageHeader title="Video checks">
        Individual lawyers book a {VIDEO_CHECK_MINUTES}-minute check in these hours. They never see
        a check with the firm you are linked to.
      </PageHeader>
      <div className="grid max-w-2xl gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Booked with you</CardTitle>
            <CardDescription>The next checks, soonest first. UK time.</CardDescription>
          </CardHeader>
          <CardContent>
            {checks.error ? (
              <ErrorState error={checks.error} onRetry={checks.reload} />
            ) : !checks.data ? (
              <LoadingBlock rows={2} />
            ) : checks.data.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing booked yet.</p>
            ) : (
              <ul className="divide-y">
                {checks.data.map((check) => (
                  <li
                    key={check.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <Link
                        href={`/admin/firms/${check.firm.id}`}
                        className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline"
                      >
                        {check.firm.name}
                      </Link>
                      <p className="text-sm text-muted-foreground">
                        {formatDayTime(check.startsAt)}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={`/api/admin/video-checks/${check.id}/calendar.ics`}
                        className={buttonVariants({ variant: "ghost", className: "h-11" })}
                      >
                        <CalendarPlus aria-hidden />
                        Add to calendar
                      </a>
                      <Link
                        href={`/admin/video-checks/${check.id}/call`}
                        className={buttonVariants({ variant: "outline", className: "h-11" })}
                      >
                        Open the call
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        {hours.error ? (
          <ErrorState error={hours.error} onRetry={hours.reload} />
        ) : !hours.data ? (
          <LoadingBlock rows={3} />
        ) : (
          <HoursForm
            key={JSON.stringify(hours.data.hours)}
            path="/admin/availability"
            hours={hours.data.hours}
            description="When you can take video checks. UK time. Leave a day empty if you are not free."
            onSaved={hours.reload}
          />
        )}
      </div>
    </>
  );
}
