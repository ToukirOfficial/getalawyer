"use client";

import type { Page } from "@gal/shared";
import { Button } from "./ui/button";

export function Pager({ page, onPage }: { page: Page<unknown>; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(page.total / page.pageSize));
  if (pages <= 1) return null;
  return (
    <nav className="mt-4 flex items-center justify-between gap-3" aria-label="Pages">
      <Button
        variant="outline"
        className="h-11"
        disabled={page.page <= 1}
        onClick={() => onPage(page.page - 1)}
      >
        Previous
      </Button>
      <p className="text-sm text-muted-foreground">
        Page {page.page} of {pages}
      </p>
      <Button
        variant="outline"
        className="h-11"
        disabled={page.page >= pages}
        onClick={() => onPage(page.page + 1)}
      >
        Next
      </Button>
    </nav>
  );
}

/** A search box that asks the API only when the person submits. */
export function SearchBox({
  label,
  onSearch,
}: {
  label: string;
  onSearch: (query: string) => void;
}) {
  return (
    <form
      role="search"
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(String(new FormData(event.currentTarget).get("q") ?? "").trim());
      }}
    >
      <input
        name="q"
        type="search"
        aria-label={label}
        placeholder={label}
        className="h-11 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:w-64"
      />
      <Button type="submit" variant="outline" className="h-11">
        Search
      </Button>
    </form>
  );
}
