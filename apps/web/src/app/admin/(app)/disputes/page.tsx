"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { DISPUTE_STATUS_LABELS, DISPUTE_STATUSES, type DisputeRowDto } from "@gal/shared";
import { AdminList } from "@/components/admin-list";
import { DisputeTimers } from "@/components/dispute-timer";

export default function DisputesPage() {
  const [now] = useState(() => Date.now());
  return (
    <AdminList<DisputeRowDto>
      title="Disputes"
      intro="Problems reported about a booking. Answer within 24 hours, settle within 5 working days."
      path="/admin/disputes"
      searchLabel="Search by reference, client or firm"
      statuses={DISPUTE_STATUSES}
      statusLabels={DISPUTE_STATUS_LABELS}
      row={(dispute) => (
        <li key={dispute.id}>
          <Link
            href={`/admin/disputes/${dispute.id}`}
            className="flex min-h-16 flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted/60"
          >
            <span className="min-w-0 flex-1 basis-64">
              <span className="block truncate font-medium">
                {dispute.booking.clientName}, {dispute.firm.name}
              </span>
              <span className="block truncate text-sm text-muted-foreground">
                {dispute.message}
              </span>
            </span>
            <span className="text-sm font-medium">{DISPUTE_STATUS_LABELS[dispute.status]}</span>
            <DisputeTimers dispute={dispute} now={now} />
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        </li>
      )}
    />
  );
}
