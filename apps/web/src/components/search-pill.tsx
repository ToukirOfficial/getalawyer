import { ChevronDown, Search } from "lucide-react";
import type { PublicAreaDto } from "@gal/shared";
import { cn } from "@/lib/utils";

/**
 * The glass search: area of law, where, and talk now or book. A plain GET form to /find, so it
 * works before any script has loaded and the search can be shared.
 */
export function SearchPill({
  areas,
  defaults = {},
  tone = "page",
  keep = {},
  className,
}: {
  areas: PublicAreaDto[];
  defaults?: { area?: string; near?: string; online?: string };
  /** Other filters already chosen, carried along so a new search keeps them. */
  keep?: Record<string, string | undefined>;
  /** "photo" sits on the dark hero photo in both themes; "page" follows the theme. */
  tone?: "photo" | "page";
  className?: string;
}) {
  const onPhoto = tone === "photo";
  const segment = cn(
    "relative grid min-w-0 gap-0.5 rounded-2xl px-5 py-2.5 transition-colors focus-within:outline-none md:rounded-full",
    onPhoto
      ? "hover:bg-white/8 focus-within:bg-white/10 focus-within:ring-2 focus-within:ring-[oklch(0.82_0.14_164)]"
      : "hover:bg-muted focus-within:bg-muted focus-within:ring-2 focus-within:ring-ring",
  );
  const label = cn(
    "text-[0.8125rem] font-medium",
    onPhoto ? "text-white/75" : "text-muted-foreground",
  );
  const control =
    "w-full min-w-0 appearance-none truncate bg-transparent pr-6 text-base font-medium outline-none placeholder:font-normal";
  const option = onPhoto ? "bg-neutral-900 text-white" : "bg-popover text-popover-foreground";

  return (
    <form
      action="/find"
      method="get"
      role="search"
      aria-label="Find a lawyer"
      className={cn(
        "grid w-full max-w-4xl gap-1 rounded-[1.75rem] p-2 md:grid-cols-[1.15fr_1fr_1fr_auto] md:items-center md:rounded-full",
        onPhoto ? "glass-dark" : "border bg-card shadow-premium",
        className,
      )}
    >
      {Object.entries(keep).map(([name, value]) =>
        value ? <input key={name} type="hidden" name={name} value={value} /> : null,
      )}
      <label className={segment}>
        <span className={label}>Area of law</span>
        <select name="area" defaultValue={defaults.area ?? ""} className={control}>
          <option value="" className={option}>
            Any area
          </option>
          {areas.map((area) => (
            <option key={area.slug} value={area.slug} className={option}>
              {area.name}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden
          className="pointer-events-none absolute right-4 bottom-3.5 size-4 opacity-70"
        />
      </label>
      <label className={segment}>
        <span className={label}>Where</span>
        <input
          name="near"
          defaultValue={defaults.near ?? ""}
          maxLength={60}
          autoComplete="postal-code"
          placeholder="Town or postcode"
          className={cn(
            control,
            onPhoto ? "placeholder:text-white/65" : "placeholder:text-muted-foreground",
          )}
        />
      </label>
      <label className={segment}>
        <span className={label}>How</span>
        <select name="online" defaultValue={defaults.online ?? ""} className={control}>
          <option value="" className={option}>
            Book a time
          </option>
          <option value="1" className={option}>
            Talk now
          </option>
        </select>
        <ChevronDown
          aria-hidden
          className="pointer-events-none absolute right-4 bottom-3.5 size-4 opacity-70"
        />
      </label>
      <div className="p-1 md:pl-2">
        <button
          type="submit"
          className="btn-glow inline-flex h-13 w-full items-center justify-center gap-2 rounded-full px-7 text-base font-medium transition-transform outline-none focus-visible:ring-4 focus-visible:ring-ring/50 active:scale-[0.97] md:w-auto"
        >
          <Search className="size-4.5" aria-hidden />
          Search
        </button>
      </div>
    </form>
  );
}
