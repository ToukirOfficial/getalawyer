"use client";

import { useState } from "react";
import Link from "next/link";
import { MapPin, Star } from "lucide-react";
import {
  type FirmCardDto,
  type FirmPageDto,
  type LawyerCardDto,
  SERVICE_MODE_LABELS,
} from "@gal/shared";
import { formatDayTime, formatDuration, formatPounds, formatTime, priceLine } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";
import { Picture, RegulatorBadge } from "./firm-card";
import { GlowCard } from "./premium";
import { buttonVariants } from "./ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "./ui/sheet";

/** The next few free times as chips that go to booking. */
function SlotChips({ firm, className }: { firm: FirmCardDto; className?: string }) {
  if (firm.nextSlots.length === 0) return null;
  const first = firm.nextSlots[0] ?? "";
  return (
    <div className={cn("grid gap-2", className)}>
      <p className="text-[0.9375rem] text-muted-foreground">Next free {formatDayTime(first)}</p>
      <ul className="flex flex-wrap gap-2">
        {firm.nextSlots.map((slot) => (
          <li key={slot}>
            <Link
              href={`/firms/${firm.slug}/book`}
              className="btn-glass relative z-10 inline-flex h-10 items-center rounded-full px-4 text-[0.9375rem] font-medium tabular-nums outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              aria-label={`Book ${formatDayTime(slot)}`}
            >
              {formatTime(slot)}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TalkNowButton({ lawyer }: { lawyer: LawyerCardDto | undefined }) {
  if (!lawyer) {
    return (
      <span
        aria-disabled
        className="inline-flex h-11 items-center gap-2 rounded-full px-5 text-[0.9375rem] text-muted-foreground ring-1 ring-border"
      >
        <span className="size-2 rounded-full bg-muted-foreground/60" aria-hidden />
        Not online now
      </span>
    );
  }
  return (
    <Link
      href={`/lawyers/${lawyer.id}/talk`}
      className={buttonVariants({ size: "touch", className: "relative z-10 px-5" })}
    >
      <span className="size-2 animate-pulse rounded-full bg-current" aria-hidden />
      Talk now
    </Link>
  );
}

/** C-04 on /find: the premium card. Its name opens a side panel with services, prices and times. */
export function ResultCard({ firm, online }: { firm: FirmCardDto; online?: LawyerCardDto }) {
  const [open, setOpen] = useState(false);
  const lead = firm.team.find((p) => p.photoFileId) ?? firm.team[0];
  const photo = lead?.photoFileId ?? null;
  return (
    <GlowCard as="li" lift className="p-3 sm:p-4">
      <div className="grid gap-4 sm:grid-cols-[9.5rem_1fr_auto] sm:gap-6">
        <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-muted sm:aspect-[4/5]">
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element -- served by our own API
            <img
              src={`/api/public/files/${photo}`}
              alt=""
              className="size-full object-cover object-[center_25%]"
            />
          ) : (
            <Picture
              fileId={firm.logoFileId}
              name={firm.name}
              className="size-full rounded-none border-0 text-2xl"
            />
          )}
          {firm.online > 0 ? (
            <span className="glass-dark absolute top-2 left-2 inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium">
              <span className="live-dot" aria-hidden />
              Online
            </span>
          ) : null}
        </div>

        <div className="grid min-w-0 content-start gap-3 sm:py-1">
          <div className="grid gap-1.5">
            <h3 className="text-xl font-semibold tracking-tight">
              <button
                type="button"
                onClick={() => setOpen(true)}
                className="text-left outline-none after:absolute after:inset-0 after:rounded-[inherit] focus-visible:underline"
              >
                {firm.name}
              </button>
            </h3>
            <div className="flex flex-wrap items-center gap-2 text-[0.9375rem] text-muted-foreground">
              <RegulatorBadge regulator={firm.regulator} iaaLevel={firm.iaaLevel} />
              {firm.individual ? <span>Individual lawyer</span> : null}
              {firm.town ? (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="size-3.5" aria-hidden />
                  {firm.town}
                  {firm.miles !== null ? `, ${firm.miles} miles` : ""}
                </span>
              ) : null}
              {firm.rating !== null ? (
                <span className="inline-flex items-center gap-1">
                  <Star className="size-3.5" aria-hidden />
                  {firm.rating.toFixed(1)} ({firm.reviews})
                </span>
              ) : null}
            </div>
          </div>
          <ul className="flex flex-wrap gap-1.5">
            {firm.areas.map((area) => (
              <li
                key={area}
                className="rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-foreground ring-1 ring-primary/20"
              >
                {area}
              </li>
            ))}
          </ul>
          <SlotChips firm={firm} />
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3 border-t pt-4 sm:grid sm:content-between sm:justify-items-end sm:border-t-0 sm:border-l sm:pt-1 sm:pl-6">
          {firm.fromPence !== null ? (
            <p className="grid sm:text-right">
              <span className="text-[0.9375rem] text-muted-foreground">from</span>
              <span className="font-display text-5xl leading-none">
                {formatPounds(firm.fromPence)}
              </span>
            </p>
          ) : (
            <span />
          )}
          <div className="flex flex-wrap gap-2 sm:grid sm:justify-items-end">
            <TalkNowButton lawyer={online} />
            <Link
              href={`/firms/${firm.slug}/book`}
              className={buttonVariants({
                variant: "outline",
                size: "touch",
                className: "relative z-10 px-5",
              })}
            >
              Book a time
            </Link>
          </div>
        </div>
      </div>
      <FirmPanel firm={firm} online={online} open={open} onOpenChange={setOpen} />
    </GlowCard>
  );
}

/** The glass side panel: services and prices, talk-now prices and the next free times. */
function FirmPanel({
  firm,
  online,
  open,
  onOpenChange,
}: {
  firm: FirmCardDto;
  online?: LawyerCardDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const page = useApi<FirmPageDto>(open ? `/public/firms/${firm.slug}` : null);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="glass w-full gap-0 overflow-y-auto border-0 bg-popover/95 sm:max-w-lg">
        <SheetHeader className="gap-2 border-b p-6 pr-14">
          <SheetTitle className="font-display text-4xl leading-none font-normal">
            {firm.name}
          </SheetTitle>
          <SheetDescription className="flex flex-wrap items-center gap-2">
            <RegulatorBadge regulator={firm.regulator} iaaLevel={firm.iaaLevel} />
            {firm.areas.join(", ")}
          </SheetDescription>
        </SheetHeader>
        <div className="grid gap-8 p-6">
          {page.loading && !page.data ? (
            <div className="grid gap-3" aria-label="Loading prices">
              {[0, 1, 2].map((i) => (
                <div key={i} className="shimmer h-20 rounded-2xl" />
              ))}
            </div>
          ) : page.error ? (
            <p className="text-[0.9375rem] text-muted-foreground">
              The prices did not load. Open the full profile to see them.
            </p>
          ) : page.data ? (
            <>
              {page.data.talkNow.length > 0 ? (
                <section className="grid gap-3">
                  <p className="eyebrow text-primary">[ Talk now ]</p>
                  <ul className="grid grid-cols-3 gap-2">
                    {page.data.talkNow.map((price) => (
                      <li key={price.minutes} className="glass grid gap-0.5 rounded-2xl p-3">
                        <span className="text-[0.9375rem] text-muted-foreground">
                          {price.minutes} min
                        </span>
                        <span className="text-lg font-semibold">
                          {formatPounds(price.pricePence)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-[0.9375rem] text-muted-foreground">
                    Your card is charged only when you and the lawyer have both joined.
                  </p>
                </section>
              ) : null}
              <section className="grid gap-3">
                <p className="eyebrow text-primary">[ Services ]</p>
                <ul className="grid gap-2">
                  {page.data.services.map((service) => (
                    <li key={service.id}>
                      <Link
                        href={`/firms/${firm.slug}/book?service=${service.id}`}
                        className="glass flex items-start justify-between gap-4 rounded-2xl p-4 transition-colors outline-none hover:bg-foreground/5 focus-visible:ring-3 focus-visible:ring-ring/50"
                      >
                        <span className="grid gap-1">
                          <span className="font-medium">{service.name}</span>
                          <span className="text-[0.9375rem] text-muted-foreground">
                            {formatDuration(service.durationMinutes)},{" "}
                            {service.modes
                              .map((mode) => SERVICE_MODE_LABELS[mode].toLowerCase())
                              .join(", ")}
                          </span>
                        </span>
                        <span className="shrink-0 text-right font-semibold">
                          {priceLine(service)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          ) : null}
          {firm.nextSlots.length > 0 ? (
            <section className="grid gap-3">
              <p className="eyebrow text-primary">[ Next free ]</p>
              <SlotChips firm={firm} />
            </section>
          ) : null}
          <div className="flex flex-wrap gap-2 border-t pt-6">
            <TalkNowButton lawyer={online} />
            <Link
              href={`/firms/${firm.slug}/book`}
              className={buttonVariants({ variant: "outline", size: "touch", className: "px-5" })}
            >
              Book a time
            </Link>
            <Link
              href={`/firms/${firm.slug}`}
              className={buttonVariants({ variant: "ghost", size: "touch", className: "px-5" })}
            >
              Full profile
            </Link>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
