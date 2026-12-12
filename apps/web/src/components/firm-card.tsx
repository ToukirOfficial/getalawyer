import Link from "next/link";
import { buttonVariants } from "./ui/button";
import { CalendarClock, MapPin, Star } from "lucide-react";
import type { FirmCardDto, LawyerCardDto } from "@gal/shared";
import { formatDayTime, formatPounds, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { regulatorName } from "./register-link";

/** A logo or photo, or the initials when there is none. */
export function Picture({
  fileId,
  name,
  round,
  className,
}: {
  fileId: string | null;
  name: string;
  round?: boolean;
  className?: string;
}) {
  const shape = cn(
    "size-14 shrink-0 border bg-muted",
    round ? "rounded-full" : "rounded-xl",
    className,
  );
  if (fileId) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- served by our own API, any size
      <img src={`/api/public/files/${fileId}`} alt="" className={cn(shape, "object-cover")} />
    );
  }
  return (
    <span
      aria-hidden
      className={cn(shape, "grid place-items-center font-semibold text-muted-foreground")}
    >
      {initials(name)}
    </span>
  );
}

export function OnlineBadge({ count }: { count?: number }) {
  return (
    <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-ok-soft px-2.5 text-xs font-medium whitespace-nowrap text-ok">
      <span className="size-2 rounded-full bg-current" aria-hidden />
      {count && count > 1 ? `${count} lawyers online` : "Online now"}
    </span>
  );
}

/** PRD 5.10: which register the firm or lawyer is on, so clients can compare like with like. */
export function RegulatorBadge({
  regulator,
  iaaLevel,
}: {
  regulator: FirmCardDto["regulator"];
  iaaLevel: number | null;
}) {
  return (
    <span className="inline-flex h-6 items-center rounded-full border px-2.5 text-xs font-medium whitespace-nowrap">
      {regulatorName(regulator, iaaLevel)}
    </span>
  );
}

const Tags = ({ items }: { items: string[] }) => (
  <ul className="flex flex-wrap gap-1.5">
    {items.map((item) => (
      <li key={item} className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium">
        {item}
      </li>
    ))}
  </ul>
);

/** The firm's lawyers as overlapping round photos, initials when one has none. */
export function TeamFaces({ team, className }: { team: FirmCardDto["team"]; className?: string }) {
  if (team.length === 0) return null;
  return (
    <span className={cn("flex items-center", className)}>
      <span className="flex -space-x-2">
        {team.map((person) => (
          <Picture
            key={person.name}
            fileId={person.photoFileId}
            name={person.name}
            round
            className="size-8 border-2 border-card text-[0.65rem]"
          />
        ))}
      </span>
      <span className="sr-only">Lawyers: {team.map((person) => person.name).join(", ")}</span>
    </span>
  );
}

/** C-04. The whole card is one link, so it is one big target on a phone. */
export function FirmCard({ firm }: { firm: FirmCardDto }) {
  // An individual lawyer's card shows their own photo; a firm shows its logo and its lawyers.
  const lead = firm.individual ? firm.team[0] : undefined;
  return (
    <li className="relative flex gap-4 rounded-xl border bg-card p-4 transition-colors focus-within:ring-3 focus-within:ring-ring/50 hover:border-primary/50">
      {lead ? (
        <Picture fileId={lead.photoFileId} name={lead.name} round />
      ) : (
        <Picture fileId={firm.logoFileId} name={firm.name} />
      )}
      <div className="grid min-w-0 flex-1 gap-2">
        <div className="flex items-start justify-between gap-3">
          <h3 className="min-w-0 font-semibold">
            <Link
              href={`/firms/${firm.slug}`}
              className="outline-none after:absolute after:inset-0"
            >
              {firm.name}
            </Link>
          </h3>
          {firm.fromPence !== null ? (
            <p className="shrink-0 text-sm whitespace-nowrap">
              from <strong className="text-base">{formatPounds(firm.fromPence)}</strong>
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <RegulatorBadge regulator={firm.regulator} iaaLevel={firm.iaaLevel} />
          {firm.individual ? (
            <span className="text-xs text-muted-foreground">Individual lawyer</span>
          ) : null}
        </div>
        <Tags items={firm.areas} />
        {!firm.individual ? <TeamFaces team={firm.team} /> : null}
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          {firm.town ? (
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-4" aria-hidden />
              {firm.town}
              {firm.miles !== null ? ` · ${firm.miles} miles` : ""}
            </span>
          ) : null}
          {firm.rating !== null ? (
            <span className="inline-flex items-center gap-1">
              <Star className="size-4" aria-hidden />
              {firm.rating.toFixed(1)} ({firm.reviews})
            </span>
          ) : null}
          <span>{firm.languages.join(", ")}</span>
        </p>
        {firm.online > 0 ? (
          <div>
            <OnlineBadge count={firm.online} />
          </div>
        ) : firm.nextAvailable ? (
          <p className="inline-flex items-center gap-1.5 text-sm">
            <CalendarClock className="size-4 text-primary" aria-hidden />
            Next free: <span className="font-medium">{formatDayTime(firm.nextAvailable)}</span>
          </p>
        ) : null}
      </div>
    </li>
  );
}

export function LawyerCard({ lawyer, showFirm }: { lawyer: LawyerCardDto; showFirm?: boolean }) {
  return (
    <li className="relative flex items-center gap-3 rounded-xl border bg-card p-4 transition-colors focus-within:ring-3 focus-within:ring-ring/50 hover:border-primary/50">
      <Picture fileId={lawyer.photoFileId} name={lawyer.name} round />
      <div className="grid min-w-0 flex-1 gap-1">
        <h3 className="font-semibold">
          <Link
            href={lawyer.individual ? `/firms/${lawyer.firm.slug}` : `/lawyers/${lawyer.id}`}
            className="outline-none after:absolute after:inset-0"
          >
            {lawyer.name}
          </Link>
        </h3>
        <p className="text-sm text-muted-foreground">
          {showFirm ? `${lawyer.firm.name} · ` : ""}
          {lawyer.areas.join(", ")}
        </p>
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <RegulatorBadge regulator={lawyer.regulator} iaaLevel={lawyer.iaaLevel} />
          {lawyer.languages.join(", ")}
        </p>
        {lawyer.online ? (
          <div>
            <OnlineBadge />
          </div>
        ) : null}
      </div>
      {lawyer.online ? (
        <Link
          href={`/lawyers/${lawyer.id}/talk`}
          className={buttonVariants({ className: "relative z-10 h-11 shrink-0" })}
        >
          Talk now
        </Link>
      ) : null}
    </li>
  );
}
