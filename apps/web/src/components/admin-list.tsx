"use client";

import { useState } from "react";
import type { Page } from "@gal/shared";
import { useApi } from "@/lib/use-api";
import { PageHeader } from "./app-shell";
import { Pager, SearchBox } from "./pager";
import { EmptyState, ErrorState, LoadingBlock } from "./states";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";

/** A searchable admin list with a status filter and pages. */
export function AdminList<T extends { id: string }>({
  title,
  intro,
  path,
  searchLabel,
  statuses,
  statusLabels,
  row,
}: {
  title: string;
  intro: string;
  path: string;
  searchLabel: string;
  statuses: readonly string[];
  /** Plain words for the statuses, when the raw value is not one. */
  statusLabels?: Record<string, string>;
  /** `reload` fetches the list again after a row's action. */
  row: (item: T, reload: () => void) => React.ReactNode;
}) {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const query = new URLSearchParams({
    page: String(page),
    ...(q ? { q } : {}),
    ...(status ? { status } : {}),
  });
  const list = useApi<Page<T>>(`${path}?${query}`);

  return (
    <>
      <PageHeader
        title={title}
        action={
          <div className="flex flex-wrap gap-2">
            <NativeSelect
              aria-label="Filter by status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              className="[&_select]:h-11 [&_select]:text-base [&_select]:capitalize"
            >
              <NativeSelectOption value="">Any status</NativeSelectOption>
              {statuses.map((s) => (
                <NativeSelectOption key={s} value={s}>
                  {statusLabels?.[s] ?? s}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <SearchBox
              label={searchLabel}
              onSearch={(value) => {
                setQ(value);
                setPage(1);
              }}
            />
          </div>
        }
      >
        {intro}
      </PageHeader>
      {list.error ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : !list.data ? (
        <LoadingBlock />
      ) : list.data.items.length === 0 ? (
        <EmptyState title="Nothing matches">Try another search or status.</EmptyState>
      ) : (
        <>
          <div className="overflow-hidden rounded-xl border bg-card">
            <p className="border-b bg-muted/50 px-4 py-2.5 text-sm font-medium text-muted-foreground">
              {list.data.total} {list.data.total === 1 ? "result" : "results"}
            </p>
            <ul className="divide-y">{list.data.items.map((item) => row(item, list.reload))}</ul>
          </div>
          <Pager page={list.data} onPage={setPage} />
        </>
      )}
    </>
  );
}
