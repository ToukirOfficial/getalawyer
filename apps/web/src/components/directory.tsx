import Link from "next/link";
import {
  type DirectoryDto,
  LANGUAGES,
  type PublicAreaDto,
  SEARCH_MILES,
  SERVICE_MODE_LABELS,
  SERVICE_MODES,
} from "@gal/shared";
import { LawyerCard } from "./firm-card";
import { ResultCard } from "./result-card";
import { SelectField, TextField, TickField } from "./form";
import { EmptyState } from "./states";
import { Button, buttonVariants } from "./ui/button";

export type DirectorySearch = Partial<
  Record<"area" | "language" | "near" | "miles" | "online" | "mode" | "page", string>
>;

/** Next gives each value as a string or a list; only the first is used. */
export function readSearch(params: Record<string, string | string[] | undefined>): DirectorySearch {
  const search: DirectorySearch = {};
  for (const key of ["area", "language", "near", "miles", "online", "mode", "page"] as const) {
    const value = params[key];
    const first = Array.isArray(value) ? value[0] : value;
    if (first) search[key] = first;
  }
  return search;
}

/**
 * C-03. A plain GET form: the filters live in the address, so a search can be shared, and it
 * works before any script has loaded.
 */
export function DirectoryFilters({
  action,
  search,
  areas,
  sidebar = false,
}: {
  action: string;
  search: DirectorySearch;
  /** Left out on an area page, where the area is fixed. */
  areas?: PublicAreaDto[];
  /**
   * The glass sidebar on /find: the search pill above already has the area, place and talk-now
   * choice, so they are carried as hidden fields here.
   */
  sidebar?: boolean;
}) {
  return (
    <form
      action={action}
      method="get"
      aria-label="Filter the list"
      className={
        sidebar
          ? "glass grid content-start gap-5 rounded-3xl p-5 lg:sticky lg:top-28"
          : "glass grid gap-4 rounded-3xl p-5 sm:grid-cols-2 lg:grid-cols-3"
      }
    >
      {sidebar ? (
        <>
          <p className="eyebrow text-primary">[ Filters ]</p>
          {(["area", "near", "online"] as const).map((key) =>
            search[key] ? <input key={key} type="hidden" name={key} value={search[key]} /> : null,
          )}
        </>
      ) : null}
      {areas && !sidebar ? (
        <SelectField label="Area of law" name="area" defaultValue={search.area ?? ""}>
          <option value="">Any area</option>
          {areas.map((area) => (
            <option key={area.slug} value={area.slug}>
              {area.name}
            </option>
          ))}
        </SelectField>
      ) : null}
      {sidebar ? null : (
        <TextField
          label="Town or postcode"
          name="near"
          defaultValue={search.near ?? ""}
          maxLength={60}
          autoComplete="postal-code"
          placeholder="Leeds or LS1 4DY"
        />
      )}
      <SelectField label="Within" name="miles" defaultValue={search.miles ?? "25"}>
        {SEARCH_MILES.map((miles) => (
          <option key={miles} value={miles}>
            {miles} miles
          </option>
        ))}
      </SelectField>
      <SelectField label="Language" name="language" defaultValue={search.language ?? ""}>
        <option value="">Any language</option>
        {LANGUAGES.map((language) => (
          <option key={language} value={language}>
            {language}
          </option>
        ))}
      </SelectField>
      <SelectField label="How to meet" name="mode" defaultValue={search.mode ?? ""}>
        <option value="">Any way</option>
        {SERVICE_MODES.map((mode) => (
          <option key={mode} value={mode}>
            {SERVICE_MODE_LABELS[mode]}
          </option>
        ))}
      </SelectField>
      <div
        className={
          sidebar
            ? "grid gap-3"
            : "flex flex-wrap items-end justify-between gap-3 sm:col-span-2 lg:col-span-1"
        }
      >
        {sidebar ? null : (
          <TickField name="online" value="1" defaultChecked={Boolean(search.online)}>
            Online now
          </TickField>
        )}
        <div className={sidebar ? "flex flex-row-reverse justify-end gap-2" : "flex gap-2"}>
          <Link href={action} className={buttonVariants({ variant: "ghost", size: "touch" })}>
            Clear
          </Link>
          <Button type="submit" size="touch">
            Search
          </Button>
        </div>
      </div>
    </form>
  );
}

function pageHref(action: string, search: DirectorySearch, page: number): string {
  const params = new URLSearchParams({ ...search, page: String(page) });
  if (page === 1) params.delete("page");
  const query = params.toString();
  return query ? `${action}?${query}` : action;
}

/** C-02: lawyers who are online first, then firms, in pages. */
export function DirectoryResults({
  action,
  search,
  result,
}: {
  action: string;
  search: DirectorySearch;
  result: DirectoryDto;
}) {
  const pages = Math.max(1, Math.ceil(result.total / result.pageSize));
  return (
    <div className="grid gap-6">
      {result.placeNotFound ? (
        <p role="status" className="rounded-2xl border bg-warn-soft px-4 py-3 text-sm text-warn">
          We could not find “{search.near}”, so firms everywhere are shown. Try a full postcode or a
          nearby town.
        </p>
      ) : null}
      {result.onlineLawyers.length > 0 ? (
        <section aria-labelledby="online-heading" className="grid gap-3">
          <h2 id="online-heading" className="flex items-center gap-2.5 text-lg font-semibold">
            <span className="live-dot" aria-hidden />
            Online now
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {result.onlineLawyers.map((lawyer) => (
              <LawyerCard key={lawyer.id} lawyer={lawyer} showFirm />
            ))}
          </ul>
        </section>
      ) : null}
      <section aria-labelledby="firms-heading" className="grid gap-3">
        <h2 id="firms-heading" className="text-lg font-semibold" role="status">
          {result.total === 1 ? "1 firm" : `${result.total} firms`}
          {result.place ? ` near ${result.place}` : ""}
        </h2>
        {result.firms.length === 0 ? (
          <EmptyState
            title={search.online ? "Nobody is online right now" : "No firms match"}
            action={
              <Link href={action} className={buttonVariants({ variant: "outline", size: "touch" })}>
                Clear the filters
              </Link>
            }
          >
            {search.online
              ? "Untick “Online now” to see when each firm is next free."
              : "Try a wider distance or fewer filters."}
          </EmptyState>
        ) : (
          <ul className="grid gap-4">
            {result.firms.map((firm) => (
              <ResultCard
                key={firm.slug}
                firm={firm}
                online={result.onlineLawyers.find((lawyer) => lawyer.firm.slug === firm.slug)}
              />
            ))}
          </ul>
        )}
      </section>
      {pages > 1 ? (
        <nav aria-label="Pages" className="flex items-center justify-between gap-3">
          {result.page > 1 ? (
            <Link
              href={pageHref(action, search, result.page - 1)}
              className={buttonVariants({ variant: "outline", size: "touch" })}
            >
              Previous
            </Link>
          ) : (
            <span />
          )}
          <p className="text-sm text-muted-foreground">
            Page {result.page} of {pages}
          </p>
          {result.page < pages ? (
            <Link
              href={pageHref(action, search, result.page + 1)}
              className={buttonVariants({ variant: "outline", size: "touch" })}
            >
              Next
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </div>
  );
}
