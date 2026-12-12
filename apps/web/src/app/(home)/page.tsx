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

/** A section that runs the full width of the window, with its content kept to the site width. */
const inner = "container-site";
const display = "font-display text-[2.75rem] leading-[0.98] sm:text-6xl lg:text-[4.5rem]";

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

function Eyebrow({ children, className }: { children: string; className?: string }) {
  return <p className={cn("eyebrow text-primary", className)}>[ {children} ]</p>;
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

  return (
    <>
      {/* 1. Hero: a full-bleed photo of a video call, the headline and the search. */}
      <section className="relative isolate -mt-20 flex min-h-[88vh] items-end overflow-hidden text-white sm:-mt-22">
        {/* eslint-disable-next-line @next/next/no-img-element -- local stock photo, served as is */}
        <img
          src="/images/hero-call.jpg"
          alt=""
          className="absolute inset-0 -z-20 size-full object-cover object-[72%_center] sm:object-[80%_center]"
        />
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,oklch(0.12_0.015_170/0.92)_0%,oklch(0.12_0.015_170/0.72)_45%,oklch(0.12_0.015_170/0.25)_100%)] max-sm:bg-[linear-gradient(180deg,oklch(0.12_0.015_170/0.55)_0%,oklch(0.12_0.015_170/0.85)_55%,oklch(0.12_0.015_170/0.95)_100%)]"
        />
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 -z-10 h-40 bg-gradient-to-b from-transparent to-background"
        />
        <div aria-hidden className="grain absolute inset-0 -z-10" />
        <div className={cn(inner, "grid gap-7 pt-36 pb-24 sm:pb-28 lg:pb-32")}>
          <Reveal>
            <Link
              href="/portal/signup"
              className="glass-dark inline-flex min-h-9 items-center gap-2.5 rounded-full py-1 pr-4 pl-1.5 text-[0.9375rem]"
            >
              <span className="rounded-full bg-[oklch(0.82_0.14_164)] px-2.5 py-0.5 text-xs font-semibold text-[oklch(0.2_0.04_170)]">
                New
              </span>
              Freelance solicitors and barristers can now join
            </Link>
          </Reveal>
          <Reveal delay={0.08}>
            <h1 className="max-w-[15ch] font-display text-[clamp(3.5rem,7vw,6.5rem)] leading-[0.95]">
              Advice from a verified lawyer, at a price you see first.
            </h1>
          </Reveal>
          <Reveal delay={0.16}>
            <p className="max-w-xl text-lg text-white/85 sm:text-xl">
              UK firms and lawyers checked against their regulator. Talk now by video, or book a
              time that suits you.
            </p>
          </Reveal>
          <Reveal delay={0.24}>
            <SearchPill areas={areas} />
          </Reveal>
          {online > 0 ? (
            <p className="flex items-center gap-2.5 text-[0.9375rem] text-white/90" role="status">
              <span className="live-dot" aria-hidden />
              <TickNumber value={online} className="font-semibold" />{" "}
              {online === 1 ? "lawyer" : "lawyers"} online now
            </p>
          ) : null}
        </div>
      </section>

      {/* 2. The product: our talk-now call screen, floating over a light beam. */}
      {call ? (
        <section aria-labelledby="call-heading" className="container-site relative py-20 sm:py-28">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 -z-10 mx-auto h-[38rem] w-[42rem] max-w-full bg-[radial-gradient(ellipse_at_top,color-mix(in_oklch,var(--glow)_32%,transparent),transparent_65%)]"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute top-0 left-1/2 -z-10 h-20 w-px -translate-x-1/2 bg-gradient-to-b from-transparent to-glow opacity-80 sm:h-24"
          />
          <Reveal className="mx-auto grid max-w-2xl justify-items-center gap-4 text-center">
            <Eyebrow>Talk now</Eyebrow>
            <h2 id="call-heading" className={display}>
              A lawyer on video, in your browser.
            </h2>
            <p className="max-w-lg text-lg text-muted-foreground">
              Pick a lawyer who is online and a 15, 30 or 60-minute call. Your card is charged only
              when you have both joined.
            </p>
          </Reveal>

          <Reveal delay={0.1} className="relative mx-auto mt-14 max-w-4xl">
            <div
              aria-hidden
              className="perspective-grid absolute inset-x-[-20%] top-[70%] -z-10 h-[26rem]"
            />
            <div
              aria-hidden
              className="blob -bottom-16 left-1/2 -z-10 h-48 w-[70%] -translate-x-1/2 opacity-60"
            />
            <div className="glass overflow-hidden rounded-[1.75rem] p-2 shadow-premium sm:p-2.5">
              <div className="relative aspect-[4/5] overflow-hidden rounded-[1.25rem] bg-[oklch(0.13_0.012_170)] text-white sm:aspect-[16/10]">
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
                  className="absolute right-3 bottom-20 grid aspect-[3/4] w-20 place-items-center rounded-2xl border border-white/15 bg-[linear-gradient(160deg,oklch(0.32_0.04_170),oklch(0.18_0.02_170))] text-[0.9375rem] text-white/80 sm:right-5 sm:bottom-24 sm:w-32"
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
              <GlowCard className="glass mx-auto mt-4 grid max-w-sm gap-1 bg-card/85 p-5 sm:absolute sm:top-[18%] sm:-left-10 sm:mt-0 sm:w-64 lg:-left-28">
                <p className="eyebrow text-muted-foreground">[ Price ]</p>
                <p className="font-display text-5xl">{formatPounds(callPrice.pricePence)}</p>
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
        className="container-site grid gap-12 py-20 sm:py-28"
      >
        <Reveal className="grid max-w-3xl gap-4">
          <Eyebrow>How it works</Eyebrow>
          <h2 id="bento-heading" className={display}>
            Everything you need to choose, before you pay a penny.
          </h2>
        </Reveal>
        <div className="grid gap-4 md:grid-cols-6">
          {/* Price first */}
          <Reveal className="md:col-span-4">
            <GlowCard className="grid h-full gap-6 p-6 sm:grid-cols-[1fr_1.1fr] sm:p-8">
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
                <div className="glass grid content-start gap-3 self-start rounded-2xl p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="grid gap-1">
                      <p className="font-semibold">{service.name}</p>
                      <p className="text-[0.9375rem] text-muted-foreground">
                        {callFirm.name}, {formatDuration(service.durationMinutes)}
                      </p>
                    </div>
                    <p className="font-display text-4xl leading-none">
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
            <GlowCard className="grid h-full content-start gap-5 p-6 sm:p-8">
              <div className="grid gap-3">
                <Eyebrow>Talk now</Eyebrow>
                <h3 className="text-2xl font-semibold tracking-tight">See who is free.</h3>
              </div>
              <ul className="grid gap-2.5">
                {people.map((person) => (
                  <li
                    key={person.key}
                    className="glass flex items-center gap-3 rounded-2xl px-3 py-2.5"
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
            <GlowCard className="grid h-full content-start gap-5 p-6 sm:p-8">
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
                            i === 0
                              ? "bg-primary/14 text-foreground ring-1 ring-primary/50"
                              : "btn-glass",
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
            </GlowCard>
          </Reveal>

          {/* Verified */}
          <Reveal delay={0.08} className="md:col-span-2">
            <GlowCard className="grid h-full content-start gap-5 p-6 sm:p-8">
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
            </GlowCard>
          </Reveal>

          {/* Video */}
          <Reveal delay={0.12} className="md:col-span-2">
            <GlowCard className="grid h-full content-start gap-5 p-6 sm:p-8">
              <div className="grid gap-3">
                <Eyebrow>Video in the browser</Eyebrow>
                <h3 className="text-2xl font-semibold tracking-tight">No app to install.</h3>
              </div>
              <div className="glass overflow-hidden rounded-2xl">
                <div className="flex items-center gap-1.5 border-b px-3 py-2" aria-hidden>
                  <span className="size-2 rounded-full bg-muted-foreground/40" />
                  <span className="size-2 rounded-full bg-muted-foreground/40" />
                  <span className="size-2 rounded-full bg-muted-foreground/40" />
                </div>
                <div className="relative grid aspect-video place-items-center bg-[linear-gradient(160deg,oklch(0.3_0.04_170),oklch(0.16_0.02_170))]">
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
                className="inline-flex min-h-11 items-center text-[0.9375rem] font-medium text-primary underline-offset-4 hover:underline"
              >
                Test your camera and microphone
              </Link>
            </GlowCard>
          </Reveal>

          {/* For firms: pay on success */}
          <Reveal delay={0.04} className="md:col-span-6">
            <GlowCard className="grid gap-6 p-6 sm:p-8 md:grid-cols-[1fr_1.3fr] md:items-center">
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
                    className="glass flex items-center justify-between gap-4 rounded-2xl px-4 py-3.5"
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
        aria-labelledby="trust-heading"
        className="grain relative overflow-hidden bg-ink py-24 text-ink-foreground sm:py-32"
      >
        <div aria-hidden className="blob -top-24 -left-24 size-[30rem] opacity-30" />
        <div
          className={cn(
            inner,
            "relative grid gap-14 [--border:oklch(1_0_0/10%)] [--card:oklch(0.21_0.02_168)] [--foreground:var(--ink-foreground)] [--hairline-top:oklch(1_0_0/6%)] [--muted-foreground:oklch(0.78_0.02_165)] [--primary:oklch(0.82_0.14_164)] lg:grid-cols-[1fr_1.1fr] lg:gap-20",
          )}
        >
          <Reveal className="grid content-start gap-6 lg:sticky lg:top-32">
            <Eyebrow>Trust</Eyebrow>
            <h2
              id="trust-heading"
              className="font-display text-5xl leading-[1] sm:text-6xl lg:text-7xl"
            >
              We check every lawyer before you see them, and keep checking.
            </h2>
            <p className="max-w-md text-lg text-muted-foreground">
              The SRA register is matched every night. Barristers, CILEx lawyers and IAA advisers
              are re-checked every 90 days. Anyone who fails is taken down until it is put right.
            </p>
          </Reveal>
          <TickList
            className="grid gap-3"
            rowClassName="glass flex items-start gap-4 rounded-3xl p-5 sm:p-6"
            items={CHECKS.map(({ title, text }) => ({ title, text }))}
          />
        </div>
      </section>

      {/* 5. Areas of law, as photo cards in a row that scrolls. */}
      {areas.length > 0 ? (
        <section
          aria-labelledby="areas-heading"
          className="container-site grid gap-10 py-20 sm:py-28"
        >
          <Reveal className="flex flex-wrap items-end justify-between gap-6">
            <div className="grid max-w-2xl gap-4">
              <Eyebrow>Areas of law</Eyebrow>
              <h2 id="areas-heading" className={display}>
                Start with what it is about.
              </h2>
            </div>
            <Link href="/find" className={buttonVariants({ variant: "outline", size: "touch" })}>
              See every lawyer
            </Link>
          </Reveal>
          <ul className="scroll-row flex min-w-0 snap-x gap-4 overflow-x-auto pb-4">
            {areas.map((area, i) => (
              <Reveal
                as="li"
                key={area.slug}
                delay={i * 0.06}
                className="shrink-0 snap-start lg:w-[calc((100%-4rem)/5)]"
              >
                <Link
                  href={`/${area.slug}-lawyer`}
                  className="group relative block aspect-[3/4] w-[16rem] overflow-hidden rounded-[1.5rem] shadow-premium outline-none focus-visible:ring-4 focus-visible:ring-ring/40 sm:w-[19rem] lg:w-full"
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
                      <span className="text-[0.9375rem] text-white/80">See lawyers and prices</span>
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
      <section className="container-site pb-8">
        <Reveal>
          <div className="grain relative isolate overflow-hidden rounded-[2rem] bg-ink px-6 py-16 text-center text-ink-foreground shadow-premium sm:px-12 sm:py-24">
            <div
              aria-hidden
              className="absolute inset-x-0 -bottom-1/2 -z-10 mx-auto h-[150%] w-[90%] bg-[radial-gradient(ellipse_at_center,color-mix(in_oklch,var(--glow)_55%,transparent),transparent_62%)] opacity-70"
            />
            <div className="mx-auto grid max-w-2xl justify-items-center gap-6">
              <p className="eyebrow text-[oklch(0.82_0.14_164)]">[ For law firms and lawyers ]</p>
              <h2 className="font-display text-5xl leading-[1] sm:text-6xl lg:text-7xl">
                Clients who are ready to talk.
              </h2>
              <p className="max-w-lg text-lg text-[oklch(0.86_0.02_165)]">
                List your fixed-price services, set your hours, and take calls and bookings from
                clients across the UK. Joining is free.
              </p>
              <div className="flex flex-wrap justify-center gap-3 [--foreground:oklch(0.96_0.008_160)] [--primary-foreground:oklch(0.2_0.04_170)] [--primary:oklch(0.82_0.14_164)]">
                <Link href="/portal/signup" className={buttonVariants({ size: "xl" })}>
                  Join as a firm or lawyer
                </Link>
                <Link
                  href="/legal/fees"
                  className={buttonVariants({ variant: "outline", size: "xl" })}
                >
                  How fees work
                </Link>
              </div>
              <p className="flex items-center gap-2 text-[0.9375rem] text-[oklch(0.8_0.02_165)]">
                <BadgeCheck className="size-4" aria-hidden />
                We check every firm and lawyer before they go live.
              </p>
            </div>
          </div>
        </Reveal>
      </section>
    </>
  );
}
