"use client";

import { useState } from "react";
import type { AuditLogDto, Page } from "@gal/shared";
import { formatDateTime } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { PageHeader } from "@/components/app-shell";
import { Pager, SearchBox } from "@/components/pager";
import { EmptyState, ErrorState, LoadingBlock } from "@/components/states";

const show = (value: unknown): string => (value == null ? "—" : JSON.stringify(value));

export default function AuditPage() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const query = new URLSearchParams({ page: String(page), ...(q ? { q } : {}) });
  const log = useApi<Page<AuditLogDto>>(`/admin/audit?${query}`);

  return (
    <>
      <PageHeader
        title="Audit log"
        action={
          <SearchBox
            label="Search by action"
            onSearch={(value) => {
              setQ(value);
              setPage(1);
            }}
          />
        }
      >
        Who did what and when, with the values before and after. It cannot be edited.
      </PageHeader>
      {log.error ? (
        <ErrorState error={log.error} onRetry={log.reload} />
      ) : !log.data ? (
        <LoadingBlock />
      ) : log.data.items.length === 0 ? (
        <EmptyState title={q ? "Nothing matches that action" : "Nothing logged yet"} />
      ) : (
        <>
          <ul className="divide-y rounded-xl border bg-card">
            {log.data.items.map((row) => (
              <li key={row.id} className="grid gap-1 px-4 py-3 sm:grid-cols-[11rem_1fr] sm:gap-4">
                <p className="text-sm text-muted-foreground">{formatDateTime(row.at)}</p>
                <div className="min-w-0">
                  <p className="font-medium">
                    <code className="rounded bg-muted px-1.5 py-0.5 text-sm">{row.action}</code>
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {row.actor}
                    {row.firm ? ` · ${row.firm}` : ""}
                  </p>
                  <dl className="mt-1 grid gap-x-4 text-xs text-muted-foreground sm:grid-cols-2">
                    <div className="min-w-0">
                      <dt className="inline font-medium">Before: </dt>
                      <dd className="inline break-words">{show(row.before)}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="inline font-medium">After: </dt>
                      <dd className="inline break-words">{show(row.after)}</dd>
                    </div>
                  </dl>
                </div>
              </li>
            ))}
          </ul>
          <Pager page={log.data} onPage={setPage} />
        </>
      )}
    </>
  );
}
