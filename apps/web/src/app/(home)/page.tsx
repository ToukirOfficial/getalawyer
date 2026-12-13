import Link from "next/link";
import {
  BadgeCheck,
  FileBadge,
  IdCard,
  Mic,
  PhoneCall,
  PhoneOff,
  ScrollText,
  Search,
  ShieldCheck,
  Video,
} from "lucide-react";
import {
  type DirectoryDto,
  type FirmCardDto,
  type FirmPageDto,
  type HomeDto,
  SERVICE_MODE_LABELS,
} from "@gal/shared";
import { formatDayTime, formatDuration, formatPounds, formatTime } from "@/lib/format";
import { publicApi } from "@/lib/server-api";
import { cn } from "@/lib/utils";
import { Picture } from "@/components/firm-card";
import { CallTimer, GlowCard, Reveal, TickList, TickNumber } from "@/components/premium";
import { SearchPill } from "@/components/search-pill";
import { buttonVariants } from "@/components/ui/button";

/** Section headlines: tight sans, with the last phrase in the italic serif. */
const h2 = "heading text-[clamp(2.5rem,5vw,3.75rem)]";
/** Where each hero card sits in the fan: tilt, drop and stacking. */
const FAN = [
  "z-0 -rotate-[8deg] translate-y-10 max-sm:hidden",
  "z-[1] -rotate-[4deg] translate-y-3",
  "z-10 -translate-y-1",
  "z-[1] rotate-[4deg] translate-y-3",
  "z-0 rotate-[8deg] translate-y-10 max-sm:hidden",
];

/** PRD 5.10: the checks a verifier does before anyone is listed. */
const CHECKS = [
  {
    icon: ScrollText,
    title: "Register check",
    text: "On the SRA, Bar Standards Board, CILEx Regulation or IAA register, practising, with no current suspension.",
  },
  {
    icon: PhoneCall,
    title: "Contact check",
    text: "We call or email the details on the register, never the ones the applicant gave us.",
  },
  {
    icon: IdCard,
    title: "Identity check",
    text: "The name on their verified payout account must match the name on the register.",
  },
  {
    icon: FileBadge,
    title: "Insurance and certificates",
    text: "Indemnity insurance and a practising certificate, each with an expiry date. When one runs out, they are hidden until it is renewed.",
  },
  {
    icon: Video,
    title: "Video check for lawyers on their own",
    text: "A short video call with one of our verifiers, showing photo ID that matches the register.",
  },
];

/** Photos for the areas of law we list; an area without one gets a plain gradient. */
const AREA_PHOTOS: Record<string, string> = {
  immigration: "/images/areas/immigration.jpg",
  family: "/images/areas/family.jpg",
  employment: "/images/areas/employment.jpg",
  housing: "/images/areas/housing.jpg",
  criminal: "/images/areas/criminal.jpg",
};

/** The first firm with a lawyer photo, and that lawyer. */
function featured(firms: FirmCardDto[], skip?: string) {
  for (const firm of firms) {
    if (firm.slug === skip) continue;
    const person = firm.team.find((p) => p.photoFileId);
    if (person) return { firm, person };
  }
  return null;
}

/** A small label with the green dot, for cards. */
function Eyebrow({ children, className }: { children: string; className?: string }) {
  return (
    <p
      className={cn(
        "inline-flex items-center gap-2 text-[0.8125rem] font-medium text-muted-foreground",
        className,
      )}
    >
      <span className="size-1.5 rounded-full bg-brand" aria-hidden />
      {children}
    </p>
  );
}

/** The opening of a section: a chip, a headline whose last phrase is in the serif, and a line. */
function SectionIntro({
  id,
  chip,
  title,
  accent,
  children,
  align = "center",
}: {
  id: string;
  chip: string;
  title: string;
  accent: string;
  children?: React.ReactNode;
  align?: "center" | "start";
}) {
  return (
    <Reveal
      className={cn(
        "grid gap-5",
        align === "center" ? "mx-auto max-w-3xl justify-items-center text-center" : "max-w-2xl",
      )}
    >
      <p className="chip h-8 px-3.5 text-[0.8125rem]">
        <span className="size-1.5 rounded-full bg-brand" aria-hidden />
        {chip}
      </p>
      <h2 id={id} className={h2}>
        {title} <span className="accent">{accent}</span>
      </h2>
      {children ? <p className="max-w-xl text-lg text-muted-foreground">{children}</p> : null}
    </Reveal>
  );
}

export default async function HomePage() {
  const [home, directory] = await Promise.all([
    publicApi<HomeDto>("/home"),
    publicApi<DirectoryDto>("/directory"),
  ]);
  const areas = home?.areas ?? [];
  const online = home?.onlineLawyers ?? 0;
  const firms = directory?.firms ?? [];
  const call = featured(firms);
  const booking = featured(
    firms.filter((firm) => firm.nextSlots.length > 0),
    call?.firm.slug,
  );
  const callFirm = call ? await publicApi<FirmPageDto>(`/firms/${call.firm.slug}`) : null;
  const callPrice =
    callFirm?.talkNow.find((price) => price.minutes === 30) ?? callFirm?.talkNow[0] ?? null;
  const service =
    callFirm?.services.find((s) => s.priceType !== "free") ?? callFirm?.services[0] ?? null;
  // Real people for the talk-now tile: lawyers online now first, then others and their next time.
  const people = [
    ...(directory?.onlineLawyers ?? []).map((lawyer) => ({
      key: lawyer.id,
      name: lawyer.name,
      photo: lawyer.photoFileId,
      firm: lawyer.firm.name,
      online: true,
      next: null as string | null,
    })),
    ...firms.flatMap((firm) =>
      firm.team
        .filter((p) => p.photoFileId)
        .slice(0, 1)
        .map((p) => ({
          key: `${firm.slug}-${p.name}`,
          name: p.name,
          photo: p.photoFileId,
          firm: firm.name,
          online: firm.online > 0,
          next: firm.nextAvailable,
        })),
    ),
  ].slice(0, 3);
  // The hero fan: real lawyers with photos, one per firm first so the row shows several firms.
  const withPhotos = firms.map((firm) => firm.team.filter((p) => p.photoFileId));
  const fan = Array.from({ length: 3 }, (_, round) =>
    firms.flatMap((firm, i) => {
      const person = withPhotos[i]?.[round];
      return person
        ? [
            {
              firm,
              name: person.name,
              photo: person.photoFileId as string,
              key: `${firm.slug}-${round}`,
            },
          ]
        : [];
    }),
  )
    .flat()
    .slice(0, 5);
  const lowest = firms.reduce<number | null>(
    (min, firm) =>
      firm.fromPence !== null && (min === null || firm.fromPence < min) ? firm.fromPence : min,
    null,
  );

  return (
    <>
      {/* 1. Hero: the promise, the search, and a fan of real lawyers. */}
      <section className="relative isolate -mt-18 overflow-hidden pt-18">
        <div
          aria-hidden
          className="washes absolute inset-0 -z-10 [mask-image:linear-gradient(to_bottom,black_60%,transparent)]"
        />
        <div className="container-site relative grid justify-items-center gap-7 pt-10 pb-6 text-center sm:pt-14">
          <Reveal>
            <p className="chip h-9 px-4">
              <ShieldCheck className="size-4 text-ok" aria-hidden />
              <span className="sm:hidden">Checked against UK regulators</span>
              <span className="max-sm:hidden">
                Checked against the SRA, BSB, CILEx and IAA registers
              </span>
            </p>
          </Reveal>
          <div className="relative">
            <Reveal delay={0.06}>
              <h1 className="heading max-w-[14ch] text-[clamp(3.5rem,7vw,6.5rem)] leading-[0.98]">
                Advice from a verified lawyer,{" "}
                <span className="accent">at a price you see first</span>
              </h1>
            </Reveal>
            {lowest !== null ? (
              <Reveal delay={0.3} className="absolute top-[22%] -left-44 hidden -rotate-6 xl:block">
                <p className="chip h-10 px-4 text-[0.9375rem]">
                  <BadgeCheck className="size-4 text-ok" aria-hidden />
                  Fixed prices from {formatPounds(lowest)}
                </p>
              </Reveal>
            ) : null}
            <Reveal
              delay={0.38}
              className="absolute -right-48 bottom-[18%] hidden rotate-[5deg] xl:block"
            >
              <p className="chip h-10 px-4 text-[0.9375rem]">
                <Video className="size-4 text-ok" aria-hidden />
                Video in your browser, no app
              </p>
            </Reveal>
          </div>
          <Reveal delay={0.12}>
            <p className="mx-auto max-w-xl text-lg text-muted-foreground sm:text-xl">
              UK firms and lawyers, checked against their regulator. Talk now by video, or book a
              time that suits you.
            </p>
          </Reveal>
          <Reveal delay={0.18} className="w-full">
            <SearchPill areas={areas} className="mx-auto text-left" />
          </Reveal>
          {online > 0 ? (
            <p className="flex items-center gap-2.5 text-[0.9375rem]" role="status">
              <span className="live-dot" aria-hidden />
              <TickNumber value={online} className="font-semibold" />{" "}
              {online === 1 ? "lawyer" : "lawyers"} online now
            </p>
          ) : null}
        </div>

        {fan.length >= 3 ? (
          <div className="container-site relative pb-12 sm:pb-16">
            <ul className="flex items-start justify-center">
              {fan.map((card, i) => (
                <Reveal
                  as="li"
                  key={card.key}
                  delay={0.2 + i * 0.07}
                  className={cn("-mx-1 shrink-0 sm:-mx-1.5", FAN[i])}
                >
                  <Link
                    href={`/firms/${card.firm.slug}`}
                    className="group relative block aspect-[3/4] w-[7.25rem] overflow-hidden rounded-[1.25rem] border-[3px] sm:rounded-[1.5rem] sm:border-4 border-card bg-muted shadow-premium outline-none transition-transform duration-300 focus-visible:ring-4 focus-visible:ring-ring/40 motion-safe:hover:-translate-y-2 sm:w-[12rem] lg:w-[14.5rem]"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- served by our own API */}
                    <img
                      src={`/api/public/files/${card.photo}`}
                      alt=""
                      className="absolute inset-0 size-full object-cover object-[center_22%] transition-transform duration-500 group-hover:scale-105"
                    />
                    <span
                      aria-hidden
                      className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/5 to-transparent"
                    />
                    <span className="glass-dark absolute top-2.5 left-2.5 inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium">
                      {card.firm.online > 0 ? (
                        <>
                          <span className="live-dot" aria-hidden />
                          Online
                        </>
                      ) : card.firm.fromPence !== null ? (
                        `From ${formatPounds(card.firm.fromPence)}`
                      ) : (
                        card.firm.regulator.toUpperCase()
                      )}
                    </span>
                    <span className="absolute inset-x-3 bottom-3 grid text-left text-white">
                      <span className="truncate text-[0.9375rem] font-semibold">{card.name}</span>
                      <span className="truncate text-xs text-white/80 sm:text-[0.8125rem]">
                        {card.firm.individual ? "Individual lawyer" : card.firm.name}
                      </span>
                    </span>
                  </Link>
                </Reveal>
              ))}
            </ul>
            <p className="accent mt-10 flex items-center justify-center gap-2 text-xl text-muted-foreground sm:mt-14">
              <svg
                aria-hidden
                viewBox="0 0 24 24"
                className="size-5 -rotate-12"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              >
                <path d="M4 20c6-1 12-6 14-15M18 5l-4 1M18 5l1 4" />
              </svg>
              A few of the lawyers you can book
            </p>
          </div>
        ) : null}
      </section>

      {/* 2. The product: our talk-now call screen, floating over a light beam. */}
      {call ? (
        <section aria-labelledby="call-heading" className="container-site relative py-16 sm:py-24">
          <SectionIntro
            id="call-heading"
            chip="Talk now"
            title="A lawyer on video,"
            accent="in your browser"
          >
            Pick a lawyer who is online and a 15, 30 or 60-minute call. Your card is charged only
            when you have both joined.
          </SectionIntro>

          <Reveal delay={0.1} className="relative mx-auto mt-14 max-w-4xl">
            <div
              aria-hidden
              className="blob -bottom-20 left-1/2 -z-10 h-64 w-[80%] -translate-x-1/2"
            />
            <div className="overflow-hidden rounded-[2rem] border bg-card p-2 shadow-premium sm:p-2.5">
              <div className="relative aspect-[4/5] overflow-hidden rounded-[1.25rem] bg-[oklch(0.16_0_0)] text-white sm:aspect-[16/10]">
                {/* The lawyer's portrait video, on a soft blur of itself like a real call. */}
                {/* eslint-disable-next-line @next/next/no-img-element -- served by our own API */}
                <img
                  src={`/api/public/files/${call.person.photoFileId}`}
                  alt=""
                  aria-hidden
                  className="absolute inset-0 size-full scale-125 object-cover opacity-50 blur-2xl"
                />
                {/* eslint-disable-next-line @next/next/no-img-element -- served by our own API */}
                <img
                  src={`/api/public/files/${call.person.photoFileId}`}
                  alt=""
                  className="absolute inset-0 size-full object-cover sm:left-1/2 sm:w-auto sm:-translate-x-1/2"
                />
                <div
                  aria-hidden
                  className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/40"
                />
                <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-2 sm:inset-x-5 sm:top-5">
                  <span className="glass-dark inline-flex h-9 items-center gap-2 rounded-full px-3.5 text-[0.9375rem]">
                    <span className="size-2 rounded-full bg-red-500" aria-hidden />
                    <CallTimer minutes={callPrice?.minutes ?? 30} className="text-[0.9375rem]" />
                    <span className="text-white/75">left</span>
                  </span>
                  <span className="glass-dark hidden h-9 items-center rounded-full px-3.5 text-[0.9375rem] sm:inline-flex">
                    {callPrice ? `${callPrice.minutes}-minute call` : "Talk now"}
                  </span>
                </div>
                <p className="glass-dark absolute bottom-20 left-3 inline-flex h-9 items-center rounded-full px-3.5 text-[0.9375rem] font-medium sm:bottom-24 sm:left-5">
                  {call.person.name}
                  <span className="ml-2 hidden text-white/75 sm:inline">{call.firm.name}</span>
                </p>
                <div
                  aria-hidden
                  className="absolute right-3 bottom-20 grid aspect-[3/4] w-20 place-items-center rounded-2xl border border-white/15 bg-[linear-gradient(160deg,oklch(0.34_0.02_160),oklch(0.2_0_0))] text-[0.9375rem] text-white/80 sm:right-5 sm:bottom-24 sm:w-32"
                >
                  You
                </div>
                <div
                  aria-hidden
                  className="absolute inset-x-0 bottom-3 flex justify-center gap-2.5 sm:bottom-5"
                >
                  <span className="glass-dark grid size-12 place-items-center rounded-full">
                    <Mic className="size-5" />
                  </span>
                  <span className="glass-dark grid size-12 place-items-center rounded-full">
                    <Video className="size-5" />
                  </span>
                  <span className="grid size-12 place-items-center rounded-full bg-red-600 shadow-[0_8px_24px_-6px_rgb(220_38_38/0.7)]">
                    <PhoneOff className="size-5" />
                  </span>
                </div>
              </div>
            </div>
            {callPrice ? (
              <GlowCard className="mx-auto mt-4 grid max-w-sm gap-1 p-5 shadow-premium sm:absolute sm:top-[18%] sm:-left-10 sm:mt-0 sm:w-64 lg:-left-28">
                <Eyebrow>Price</Eyebrow>
                <p className="heading text-5xl">{formatPounds(callPrice.pricePence)}</p>
                <p className="text-[0.9375rem] text-muted-foreground">
                  for {callPrice.minutes} minutes with {call.firm.name}
                </p>
                <p className="mt-3 flex items-center gap-2 border-t pt-3 text-[0.9375rem]">
                  <span className="live-dot" aria-hidden />
                  Charged only when you both join
                </p>
              </GlowCard>
            ) : null}
          </Reveal>
        </section>
      ) : null}

      {/* 3. Bento: each tile is a small piece of the real product. */}
      <section
        aria-labelledby="bento-heading"
        className="container-site grid gap-12 py-16 sm:py-24"
      >
        <SectionIntro
          id="bento-heading"
          chip="How it works"
          title="Everything you need to choose,"
          accent="before you pay a penny"
        >
          Prices, free times and the checks we did, all on the page before you book.
        </SectionIntro>
        <div className="grid gap-4 md:grid-cols-6">
          {/* Price first */}
          <Reveal className="md:col-span-4">
            <GlowCard
              className="grid h-full gap-6 border-transparent p-6 sm:grid-cols-[1fr_1.1fr] sm:items-center sm:p-8"
              style={{ background: "var(--wash-peach)" }}
            >
              <div className="grid content-start gap-3">
                <Eyebrow>Price shown first</Eyebrow>
                <h3 className="text-2xl font-semibold tracking-tight">
                  Fixed prices on every service.
                </h3>
                <p className="text-muted-foreground">
                  Each firm sets its prices and says what is included. You see them before you give
                  any card details, with nothing added on top.
                </p>
              </div>
              {service && callFirm ? (
                <div className="grid content-start gap-3 rounded-2xl border bg-card p-5 shadow-premium">
                  <div className="flex items-start justify-between gap-3">
                    <div className="grid gap-1">
                      <p className="font-semibold">{service.name}</p>
                      <p className="text-[0.9375rem] text-muted-foreground">
                        {callFirm.name}, {formatDuration(service.durationMinutes)}
                      </p>
                    </div>
                    <p className="heading text-4xl leading-none">
                      {service.priceType === "free" ? "Free" : formatPounds(service.pricePence)}
                    </p>
                  </div>
                  <p className="line-clamp-3 text-[0.9375rem] text-muted-foreground">
                    <span className="font-medium text-foreground">Included: </span>
                    {service.included}
                  </p>
                  <div className="flex items-center justify-between gap-3 border-t pt-3">
                    <span className="text-[0.9375rem] text-muted-foreground">
                      {service.modes.map((mode) => SERVICE_MODE_LABELS[mode]).join(", ")}
                    </span>
                    <Link
                      href={`/firms/${callFirm.slug}/book?service=${service.id}`}
                      className={buttonVariants({ className: "h-10 px-4" })}
                    >
                      Book
                    </Link>
                  </div>
                </div>
              ) : null}
            </GlowCard>
          </Reveal>

          {/* Talk now */}
          <Reveal delay={0.06} className="md:col-span-2">
            <GlowCard
              className="grid h-full content-start gap-5 border-transparent p-6 sm:p-8"
              style={{ background: "var(--wash-mint)" }}
            >
              <div className="grid gap-3">
                <Eyebrow>Talk now</Eyebrow>
                <h3 className="text-2xl font-semibold tracking-tight">See who is free.</h3>
              </div>
              <ul className="grid gap-2.5">
                {people.map((person) => (
                  <li
                    key={person.key}
                    className="flex items-center gap-3 rounded-2xl border bg-card px-3 py-2.5"
                  >
                    <span className="relative">
                      <Picture fileId={person.photo} name={person.name} round className="size-10" />
                      <span
                        aria-hidden
                        className={cn(
                          "absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-card",
                          person.online ? "bg-ok" : "bg-muted-foreground",
                        )}
                      />
                    </span>
                    <span className="grid min-w-0 text-[0.9375rem]">
                      <span className="truncate font-medium">{person.name}</span>
                      <span className="truncate text-muted-foreground">
                        {person.online
                          ? "Online now"
                          : person.next
                            ? `Next free ${formatDayTime(person.next)}`
                            : person.firm}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </GlowCard>
          </Reveal>

          {/* Book a time */}
          <Reveal delay={0.04} className="md:col-span-2">
            <GlowCard className="flex h-full flex-col gap-5 p-6 sm:p-8">
              <div className="grid gap-3">
                <Eyebrow>Book a time</Eyebrow>
                <h3 className="text-2xl font-semibold tracking-tight">Real free times.</h3>
              </div>
              {booking ? (
                <div className="grid gap-3">
                  <p className="text-[0.9375rem] text-muted-foreground">
                    {booking.firm.name}, from {formatDayTime(booking.firm.nextSlots[0] ?? "")}
                  </p>
                  <ul className="grid grid-cols-2 gap-2">
                    {booking.firm.nextSlots.map((slot, i) => (
                      <li key={slot}>
                        <Link
                          href={`/firms/${booking.firm.slug}/book`}
                          className={cn(
                            "flex h-11 items-center justify-center rounded-xl text-[0.9375rem] font-medium tabular-nums transition-colors",
                            i === 0 ? "bg-primary text-primary-foreground" : "btn-glass",
                          )}
                        >
                          {formatTime(slot)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="text-muted-foreground">Firms show their next free times here.</p>
              )}
              <Link
                href="/find"
                className="mt-auto inline-flex min-h-11 items-center text-[0.9375rem] font-medium text-ok underline underline-offset-4"
              >
                See every free time
              </Link>
            </GlowCard>
          </Reveal>

          {/* Verified */}
          <Reveal delay={0.08} className="md:col-span-2">
            <GlowCard className="flex h-full flex-col gap-5 p-6 sm:p-8">
              <div className="grid gap-3">
                <Eyebrow>Verified</Eyebrow>
                <h3 className="text-2xl font-semibold tracking-tight">Checked before listing.</h3>
              </div>
              <TickList
                className="grid gap-3 text-[0.9375rem]"
                rowClassName="flex items-start gap-3"
                items={[
                  { title: "On the regulator’s register" },
                  { title: "Practising, not suspended" },
                  { title: "Insurance in date" },
                  { title: "Name matches the register" },
                ]}
              />
              <Link
                href="#trust"
                className="mt-auto inline-flex min-h-11 items-center text-[0.9375rem] font-medium text-ok underline underline-offset-4"
              >
                How we check lawyers
              </Link>
            </GlowCard>
          </Reveal>

          {/* Video */}
          <Reveal delay={0.12} className="md:col-span-2">
            <GlowCard className="flex h-full flex-col gap-5 p-6 sm:p-8">
              <div className="grid gap-3">
                <Eyebrow>Video in the browser</Eyebrow>
                <h3 className="text-2xl font-semibold tracking-tight">No app to install.</h3>
              </div>
              <div className="overflow-hidden rounded-2xl border bg-card">
                <div className="flex items-center gap-1.5 border-b px-3 py-2" aria-hidden>
                  <span className="size-2 rounded-full bg-muted-foreground/40" />
                  <span className="size-2 rounded-full bg-muted-foreground/40" />
                  <span className="size-2 rounded-full bg-muted-foreground/40" />
                </div>
                <div className="relative grid aspect-video place-items-center bg-[linear-gradient(160deg,oklch(0.36_0.03_160),oklch(0.2_0_0))]">
                  {booking ? (
                    <Picture
                      fileId={booking.person.photoFileId}
                      name={booking.person.name}
                      round
                      className="size-16 border-white/20"
                    />
                  ) : null}
                  <span className="absolute bottom-2 flex gap-1.5" aria-hidden>
                    <span className="grid size-7 place-items-center rounded-full bg-black/40 text-white">
                      <Mic className="size-3.5" />
                    </span>
                    <span className="grid size-7 place-items-center rounded-full bg-black/40 text-white">
                      <Video className="size-3.5" />
                    </span>
                  </span>
                </div>
              </div>
              <Link
                href="/device-check"
                className="mt-auto inline-flex min-h-11 items-center text-[0.9375rem] font-medium text-ok underline underline-offset-4"
              >
                Test your camera and microphone
              </Link>
            </GlowCard>
          </Reveal>

          {/* For firms: pay on success */}
          <Reveal delay={0.04} className="md:col-span-6">
            <GlowCard
              className="grid gap-6 border-transparent p-6 sm:p-8 md:grid-cols-[1fr_1.3fr] md:items-center"
              style={{ background: "var(--wash-lavender)" }}
            >
              <div className="grid gap-3">
                <Eyebrow>For firms</Eyebrow>
                <h3 className="text-2xl font-semibold tracking-tight">
                  Pay only when a new client books.
                </h3>
                <p className="text-muted-foreground">
                  Joining is free. Our fee comes out of a paid booking from a client who is new to
                  you, and bookings from your own link carry only the card processing fee.
                </p>
              </div>
              <ul className="grid gap-2 text-[0.9375rem]">
                {[
                  ["New client through Get A Lawyer", "Our fee"],
                  ["Client who has booked you before", "No fee"],
                  ["Client from your own booking link", "Processing fee only"],
                ].map(([who, fee]) => (
                  <li
                    key={who}
                    className="flex items-center justify-between gap-4 rounded-2xl border bg-card px-4 py-3.5"
                  >
                    <span>{who}</span>
                    <span
                      className={cn(
                        "shrink-0 text-right font-medium",
                        fee === "No fee" ? "text-ok" : "text-foreground",
                      )}
                    >
                      {fee}
                    </span>
                  </li>
                ))}
              </ul>
            </GlowCard>
          </Reveal>
        </div>
      </section>

      {/* 4. Trust: the five checks, in our own words. No numbers we cannot stand behind. */}
      <section
        id="trust"
        aria-labelledby="trust-heading"
        className="container-site scroll-mt-24 py-8 sm:py-12"
      >
        <div className="relative isolate overflow-hidden rounded-[2rem] border bg-card p-6 shadow-premium sm:p-12 lg:p-16">
          <div aria-hidden className="washes absolute inset-0 -z-10 opacity-80" />
          <div className="grid gap-12 lg:grid-cols-[1fr_1.1fr] lg:gap-16">
            <Reveal className="grid content-start gap-6 lg:sticky lg:top-28">
              <p className="chip h-8 w-fit px-3.5 text-[0.8125rem]">
                <span className="size-1.5 rounded-full bg-brand" aria-hidden />
                Trust
              </p>
              <h2 id="trust-heading" className={h2}>
                We check every lawyer before you see them,{" "}
                <span className="accent">and keep checking</span>
              </h2>
              <p className="max-w-md text-lg text-muted-foreground">
                The SRA register is matched every night. Barristers, CILEx lawyers and IAA advisers
                are re-checked every 90 days. Anyone who fails is taken down until it is put right.
              </p>
            </Reveal>
            <TickList
              className="grid gap-3"
              rowClassName="flex items-start gap-4 rounded-3xl border bg-card p-5 shadow-premium sm:p-6"
              items={CHECKS.map(({ title, text }) => ({ title, text }))}
            />
          </div>
        </div>
      </section>

      {/* 5. Areas of law, as photo cards in a row that scrolls. */}
      {areas.length > 0 ? (
        <section
          aria-labelledby="areas-heading"
          className="container-site grid gap-10 py-16 sm:py-24"
        >
          <Reveal className="flex flex-wrap items-end justify-between gap-6">
            <div className="grid max-w-2xl justify-items-start gap-5">
              <p className="chip h-8 px-3.5 text-[0.8125rem]">
                <span className="size-1.5 rounded-full bg-brand" aria-hidden />
                Areas of law
              </p>
              <h2 id="areas-heading" className={h2}>
                Start with <span className="accent">what it is about</span>
              </h2>
            </div>
            <Link href="/find" className={buttonVariants({ variant: "outline", size: "touch" })}>
              See every lawyer
            </Link>
          </Reveal>
          <ul className="scroll-row flex min-w-0 snap-x gap-4 overflow-x-auto">
            {areas.map((area, i) => (
              <Reveal
                as="li"
                key={area.slug}
                delay={i * 0.06}
                className="shrink-0 snap-start lg:w-[calc((100%-4rem)/5)]"
              >
                <Link
                  href={`/${area.slug}-lawyer`}
                  className="group relative block aspect-[3/4] w-[16rem] overflow-hidden rounded-[1.5rem] outline-none focus-visible:ring-4 focus-visible:ring-ring/40 sm:w-[19rem] lg:w-full"
                >
                  {AREA_PHOTOS[area.slug] ? (
                    // eslint-disable-next-line @next/next/no-img-element -- local stock photo
                    <img
                      src={AREA_PHOTOS[area.slug]}
                      alt=""
                      className="absolute inset-0 size-full object-cover transition-transform duration-700 ease-out motion-safe:group-hover:scale-105"
                    />
                  ) : (
                    <span
                      aria-hidden
                      className="absolute inset-0 bg-[linear-gradient(160deg,oklch(0.35_0.06_168),oklch(0.16_0.02_170))]"
                    />
                  )}
                  <span
                    aria-hidden
                    className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent"
                  />
                  <span className="glass-dark absolute inset-x-3 bottom-3 flex items-center justify-between gap-3 rounded-2xl px-4 py-3.5">
                    <span className="grid">
                      <span className="text-lg font-semibold">{area.name}</span>
                      <span className="text-[0.9375rem] text-white/80">See lawyers</span>
                    </span>
                    <Search className="size-4 text-white/80" aria-hidden />
                  </span>
                </Link>
              </Reveal>
            ))}
          </ul>
        </section>
      ) : null}

      {/* 6. For firms: the call to join. */}
      <section className="container-site pt-16 pb-4 sm:pt-24 sm:pb-8">
        <Reveal className="mx-auto grid max-w-3xl justify-items-center gap-6 text-center">
          <p className="chip h-8 px-3.5 text-[0.8125rem]">
            <span className="size-1.5 rounded-full bg-brand" aria-hidden />
            For law firms and lawyers
          </p>
          <h2 className={h2}>
            Clients who are <span className="accent">ready to talk</span>
          </h2>
          <p className="max-w-lg text-lg text-muted-foreground">
            List your fixed-price services, set your hours, and take calls and bookings from clients
            across the UK. Joining is free.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link href="/portal/signup" className={buttonVariants({ size: "xl" })}>
              Join as a firm or lawyer
            </Link>
            <Link href="/legal/fees" className={buttonVariants({ variant: "outline", size: "xl" })}>
              How fees work
            </Link>
          </div>
          <p className="text-[0.9375rem] text-muted-foreground">
            <BadgeCheck className="mr-2 inline size-4 align-[-0.2em] text-ok" aria-hidden />
            We check every firm and lawyer before they go live.
          </p>
        </Reveal>
      </section>
    </>
  );
}
