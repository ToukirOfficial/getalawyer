import Link from "next/link";
import {
  BadgeCheck,
  CalendarClock,
  ChevronRight,
  CircleCheck,
  FileBadge,
  IdCard,
  Mic,
  PhoneCall,
  PhoneOff,
  RefreshCw,
  ScrollText,
  Video,
} from "lucide-react";
import type { DirectoryDto, FirmCardDto, HomeDto } from "@gal/shared";
import { formatDayTime, formatPounds } from "@/lib/format";
import { publicApi } from "@/lib/server-api";
import { cn } from "@/lib/utils";
import { FirmCard, OnlineBadge, Picture, RegulatorBadge } from "@/components/firm-card";
import { SelectField, TextField } from "@/components/form";
import { Button, buttonVariants } from "@/components/ui/button";

/** A section that runs the full width of the window, with its content kept to the site width. */
const bleed = "mx-[calc(50%-50vw)]";
const inner = "mx-auto w-full max-w-site px-4 sm:px-6";
const sectionTitle = "text-[2rem] leading-[1.1] font-medium tracking-tight sm:text-[2.75rem]";

/** PRD 5.10: the checks a verifier does before anyone is listed. */
const CHECKS = [
  {
    icon: ScrollText,
    title: "Register check",
    text: "They are on the SRA, Bar Standards Board, CILEx Regulation or IAA register, practising, with no current suspension.",
  },
  {
    icon: PhoneCall,
    title: "Contact check",
    text: "We call or email the contact details on the register, never the ones the applicant gave us.",
  },
  {
    icon: IdCard,
    title: "Identity check",
    text: "The name on their verified payout account must match the name on the register.",
  },
  {
    icon: FileBadge,
    title: "Insurance and certificates",
    text: "Professional indemnity insurance and a practising certificate, each with an expiry date. When one runs out, they are hidden until it is renewed.",
  },
  {
    icon: Video,
    title: "Video check for lawyers on their own",
    text: "A short video call with one of our verifiers, showing photo ID that matches the register.",
  },
];

const STEPS = [
  {
    title: "Tell us what it is about",
    text: "Pick an area of law and, if you like, where you are. You see firms and lawyers with their prices and when they are next free.",
  },
  {
    title: "Choose how to talk",
    text: "Talk to a lawyer who is online now, or pick a time by video, phone or in person.",
  },
  {
    title: "Get advice from the lawyer",
    text: "The lawyer advises you directly. Afterwards you get a receipt and a link to your booking.",
  },
];

const QUESTIONS = [
  {
    q: "Is Get A Lawyer a law firm?",
    a: "No. We are a marketplace. The advice comes from the regulated firm or lawyer you choose, and your contract is with them.",
  },
  {
    q: "Who can I talk to?",
    a: "Law firms regulated by the SRA, CILEx Regulation or the IAA, and lawyers who work on their own: freelance solicitors, Public Access barristers and CILEx lawyers. Each card shows the regulator.",
  },
  {
    q: "What does it cost?",
    a: "Each firm or lawyer sets fixed prices for a 15, 30 or 60-minute call and for their appointments. You see the price before you give any card details, and you pay nothing on top.",
  },
  {
    q: "When is my card charged?",
    a: "For a talk-now call we place a hold, and only charge it once you and the lawyer have both joined. For an appointment you pay, or pay a deposit, when you book.",
  },
  {
    q: "Can I cancel an appointment?",
    a: "Yes. You can cancel or move it for free up to the firm's cut-off, usually 24 hours before. The firm page shows the exact rule.",
  },
  {
    q: "Is this for emergencies?",
    a: "No. If you or someone else is in immediate danger, call 999.",
  },
];

/** The first lawyer with a photo, and the firm they belong to. */
function featured(firms: FirmCardDto[], skip?: string) {
  for (const firm of firms) {
    if (firm.slug === skip) continue;
    const person = firm.team.find((p) => p.photoFileId) ?? null;
    if (person) return { firm, person };
  }
  const firm = firms.find((f) => f.slug !== skip) ?? null;
  return firm ? { firm, person: firm.team[0] ?? null } : null;
}

export default async function HomePage() {
  const [home, directory] = await Promise.all([
    publicApi<HomeDto>("/home"),
    publicApi<DirectoryDto>("/directory"),
  ]);
  const areas = home?.areas ?? [];
  const online = home?.onlineLawyers ?? 0;
  const allFirms = directory?.firms ?? [];
  const firms = allFirms.slice(0, 3);
  const call = featured(allFirms);
  const booking = featured(
    allFirms.filter((firm) => firm.nextAvailable),
    call?.firm.slug,
  );

  return (
    <>
      {/* Hero: the search, and what a call looks like. */}
      <section className="grid items-center gap-12 pt-12 pb-20 sm:pt-16 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 lg:pt-20 lg:pb-28">
        <div className="grid gap-7">
          <h1 className="text-[2.6rem] leading-[1.02] font-medium tracking-tight text-balance sm:text-6xl lg:text-[4.5rem]">
            Talk to a regulated lawyer today, at a price you see first.
          </h1>
          <p className="max-w-xl text-lg leading-relaxed text-muted-foreground sm:text-xl">
            UK law firms and lawyers who work on their own, all checked against their regulator’s
            register. Speak by video in minutes, or book a time by video, phone or in person.
          </p>
          <form
            action="/find"
            method="get"
            aria-label="Find a lawyer"
            className="grid gap-3 rounded-2xl border bg-card p-3 shadow-sm sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          >
            <SelectField label="What is it about?" name="area" defaultValue="">
              <option value="">Any area of law</option>
              {areas.map((area) => (
                <option key={area.slug} value={area.slug}>
                  {area.name}
                </option>
              ))}
            </SelectField>
            <TextField
              label="Town or postcode"
              name="near"
              maxLength={60}
              autoComplete="postal-code"
              placeholder="Optional"
            />
            <Button type="submit" size="touch">
              Find a lawyer
            </Button>
          </form>
          <ul className="grid gap-2 text-[0.9375rem] sm:flex sm:flex-wrap sm:gap-x-6">
            {["Fixed prices, shown first", "No call, no charge", "Regulated lawyers only"].map(
              (item) => (
                <li key={item} className="inline-flex items-center gap-2">
                  <CircleCheck className="size-4.5 text-primary" aria-hidden />
                  {item}
                </li>
              ),
            )}
          </ul>
          <p className="text-sm text-muted-foreground">
            Get A Lawyer is a marketplace, not a law firm. Not for emergencies: call 999.
          </p>
        </div>

        <div className="sm:pb-28 lg:pb-24">
          <CallPreview call={call} />
        </div>
      </section>

      {/* Real firms with real prices and free times. */}
      {firms.length > 0 ? (
        <section aria-labelledby="firms-now-heading" className="grid gap-8 pb-24 lg:pb-32">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="grid gap-3">
              <h2 id="firms-now-heading" className={sectionTitle}>
                {online > 0 ? "Ready to talk now" : "Lawyers you can book this week"}
              </h2>
              <p className="max-w-xl text-lg text-muted-foreground">
                {online > 0 ? (
                  <OnlineBadge count={online} />
                ) : (
                  <>Prices and next free times, straight from their diaries.</>
                )}
              </p>
            </div>
            <Link href="/find" className={buttonVariants({ variant: "outline", size: "touch" })}>
              See all {home?.firms ? `${home.firms} ` : ""}firms and lawyers
              <ChevronRight aria-hidden />
            </Link>
          </div>
          <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 [&>li]:h-full">
            {firms.map((firm) => (
              <FirmCard key={firm.slug} firm={firm} />
            ))}
          </ul>
        </section>
      ) : null}

      {/* Trust: the dark band. */}
      <section
        aria-labelledby="checks-heading"
        className={cn(bleed, "bg-ink py-20 text-ink-foreground lg:py-28")}
      >
        <div className={cn(inner, "grid gap-12 lg:grid-cols-[0.85fr_1.15fr] lg:gap-20")}>
          <div className="grid content-start gap-5 lg:sticky lg:top-24 lg:self-start">
            <ShieldMark />
            <h2 id="checks-heading" className={sectionTitle}>
              How we check every firm and lawyer
            </h2>
            <p className="max-w-md text-lg leading-relaxed text-ink-foreground/80">
              Nobody is listed until one of our verifiers has done every check by hand. There is no
              automatic approval, and the checks do not stop once someone is live.
            </p>
            <ul aria-label="Regulators we check against" className="flex flex-wrap gap-2 pt-2">
              {["SRA", "Bar Standards Board", "CILEx Regulation", "IAA"].map((name) => (
                <li
                  key={name}
                  className="rounded-full border border-ink-foreground/25 px-3 py-1 text-sm"
                >
                  {name}
                </li>
              ))}
            </ul>
            <div className="mt-4 grid gap-4 rounded-2xl bg-ink-foreground/[0.07] p-5 ring-1 ring-ink-foreground/15 sm:p-6">
              <p className="flex gap-3">
                <RefreshCw className="mt-1 size-5 shrink-0" aria-hidden />
                <span>
                  <strong className="block font-semibold">Every night</strong>
                  <span className="text-ink-foreground/75">
                    SRA firms and solicitors are checked against the SRA register.
                  </span>
                </span>
              </p>
              <p className="flex gap-3">
                <CalendarClock className="mt-1 size-5 shrink-0" aria-hidden />
                <span>
                  <strong className="block font-semibold">Every 90 days</strong>
                  <span className="text-ink-foreground/75">
                    BSB, CILEx and IAA entries are checked again. Anyone who fails is taken off.
                  </span>
                </span>
              </p>
            </div>
          </div>

          <div className="grid gap-6">
            <ol aria-label="Checks before anyone is listed" className="relative grid gap-0">
              {CHECKS.map((check, index) => (
                <li key={check.title} className="relative flex gap-5 pb-7 last:pb-0">
                  {index < CHECKS.length - 1 ? (
                    <span
                      aria-hidden
                      className="absolute top-11 bottom-0 left-[1.3125rem] w-px bg-ink-foreground/20"
                    />
                  ) : null}
                  <span className="grid size-11 shrink-0 place-items-center rounded-full bg-ink-foreground/10 ring-1 ring-ink-foreground/20">
                    <check.icon className="size-5" aria-hidden />
                  </span>
                  <div className="grid gap-1 pt-1.5">
                    <h3 className="text-lg font-semibold">{check.title}</h3>
                    <p className="max-w-xl leading-relaxed text-ink-foreground/75">{check.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* Two ways to get advice, with a large picture of a real lawyer and their next free time. */}
      <section
        aria-labelledby="ways-heading"
        className="grid items-center gap-12 py-24 lg:grid-cols-[1fr_1fr] lg:gap-20 lg:py-32"
      >
        <div className="grid gap-10">
          <div className="grid gap-4">
            <h2 id="ways-heading" className={sectionTitle}>
              Two ways to get advice
            </h2>
            <p className="max-w-lg text-lg text-muted-foreground">
              Both are with a regulated lawyer, and both show the price before you start. The price
              you see is the price you pay: we never add a fee for you.
            </p>
          </div>
          <Way
            icon={Video}
            title="Talk now"
            text="Pick a lawyer who is online and start a video call, usually within a few minutes. Choose 15, 30 or 60 minutes. Your card is only charged once you and the lawyer are both in the call."
            href="/find?online=1"
            action="See who is online"
            primary
          />
          <Way
            icon={CalendarClock}
            title="Book a time"
            text="Choose a service and a free slot that suits you, by video, phone or in person. Paid, deposit or free, always shown first. Some first calls are free."
            href="/find"
            action="Find a time"
          />
        </div>
        <BookingPreview booking={booking ?? call} />
      </section>

      {/* How it works: a real sequence, so it is numbered. */}
      <section aria-labelledby="how-heading" className="grid gap-10 border-t pt-20 pb-24 lg:pb-32">
        <div className="grid gap-3">
          <h2 id="how-heading" className={sectionTitle}>
            How it works
          </h2>
          <p className="max-w-xl text-lg text-muted-foreground">
            Three steps, no account to create. You only give your name, email and phone when you
            book.
          </p>
        </div>
        <ol className="grid gap-10 md:grid-cols-3 md:gap-12">
          {STEPS.map((step, index) => (
            <li key={step.title} className="grid content-start gap-3">
              <span aria-hidden className="font-heading text-5xl leading-none text-primary">
                {index + 1}
              </span>
              <h3 className="text-xl font-semibold">{step.title}</h3>
              <p className="text-lg leading-relaxed text-muted-foreground">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {areas.length > 0 ? (
        <section aria-labelledby="areas-heading" className="grid gap-10 pb-24 lg:pb-32">
          <h2 id="areas-heading" className={sectionTitle}>
            What do you need help with?
          </h2>
          <ul className="grid border-t md:grid-cols-2 md:gap-x-12">
            {areas.map((area) => (
              <li key={area.slug} className="border-b">
                <Link
                  href={`/${area.slug}-lawyer`}
                  className="group flex items-start justify-between gap-6 py-6 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <span className="grid gap-1.5">
                    <span className="font-heading text-2xl font-medium tracking-tight group-hover:text-primary">
                      {area.name}
                    </span>
                    {area.intro ? (
                      <span className="line-clamp-2 max-w-md text-muted-foreground">
                        {area.intro}
                      </span>
                    ) : null}
                  </span>
                  <ChevronRight
                    className="mt-2 size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                    aria-hidden
                  />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section
        aria-labelledby="faq-heading"
        className="grid gap-10 pb-24 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20 lg:pb-32"
      >
        <div className="grid content-start gap-5 lg:sticky lg:top-24">
          <h2 id="faq-heading" className={sectionTitle}>
            Questions people ask
          </h2>
          <p className="max-w-sm text-lg text-muted-foreground">
            Each firm page also shows the full price details, the cancellation rule and what is and
            is not included.
          </p>
          <div className="grid gap-3 rounded-2xl bg-secondary p-5 text-secondary-foreground">
            <p className="flex gap-3">
              <BadgeCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
              <span>
                Not happy with the advice? Complain to the firm or lawyer first, then the Legal
                Ombudsman.{" "}
                <Link href="/legal/complaints" className="font-medium underline underline-offset-4">
                  How complaints work
                </Link>
              </span>
            </p>
            <p className="flex gap-3">
              <PhoneCall className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
              <span>
                In immediate danger? Call <strong>999</strong>. This service is not for emergencies.
              </span>
            </p>
          </div>
        </div>
        <div className="divide-y border-y">
          {QUESTIONS.map((item) => (
            <details key={item.q} className="group">
              <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 py-4 text-lg font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
                {item.q}
                <ChevronRight
                  className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"
                  aria-hidden
                />
              </summary>
              <p className="max-w-2xl pb-5 text-lg leading-relaxed text-muted-foreground">
                {item.a}
              </p>
            </details>
          ))}
        </div>
      </section>

      {/* For firms and lawyers: the coloured band. */}
      <section
        aria-labelledby="join-heading"
        className="grid gap-8 rounded-3xl bg-primary p-8 text-primary-foreground sm:p-12 lg:grid-cols-[1fr_auto] lg:items-center lg:p-16"
      >
        <div className="grid gap-4">
          <h2 id="join-heading" className={cn(sectionTitle, "max-w-2xl")}>
            Run a law firm, or practise on your own? Get new clients without paying up front.
          </h2>
          <p className="max-w-2xl text-lg text-primary-foreground/85">
            Firms regulated by the SRA, CILEx Regulation or the IAA can join, and so can freelance
            solicitors, Public Access barristers and CILEx lawyers. Listing is free. You set your
            own prices and hours, clients pay you directly through Stripe, and you pay a fee only
            when we bring you a new client.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            href="/portal/signup"
            className={buttonVariants({ variant: "secondary", size: "touch" })}
          >
            Join as a firm or lawyer
          </Link>
          <Link
            href="/portal/login"
            className={buttonVariants({
              variant: "ghost",
              size: "touch",
              className:
                "text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground",
            })}
          >
            Firm log in
          </Link>
        </div>
      </section>
    </>
  );
}

function ShieldMark() {
  return (
    <span className="grid size-12 place-items-center rounded-2xl bg-ink-foreground text-ink">
      <BadgeCheck className="size-6" aria-hidden />
    </span>
  );
}

function Way({
  icon: Icon,
  title,
  text,
  href,
  action,
  primary,
}: {
  icon: typeof Video;
  title: string;
  text: string;
  href: string;
  action: string;
  primary?: boolean;
}) {
  return (
    <div className="grid gap-3 border-l-2 border-primary pl-6">
      <h3 className="flex items-center gap-2.5 font-heading text-2xl font-medium">
        <Icon className="size-5 text-primary" aria-hidden />
        {title}
      </h3>
      <p className="max-w-lg text-lg leading-relaxed text-muted-foreground">{text}</p>
      <Link
        href={href}
        className={buttonVariants({
          variant: primary ? "default" : "outline",
          size: "touch",
          className: "mt-1 w-fit",
        })}
      >
        {action}
      </Link>
    </div>
  );
}

type Featured = ReturnType<typeof featured>;

/**
 * The call room as a client sees it, drawn with the same parts as the real one (dark stage,
 * time left, mute, camera, leave), filled with a real listed lawyer and their real price.
 */
function CallPreview({ call }: { call: Featured }) {
  const person = call?.person;
  const firm = call?.firm;
  return (
    <figure className="mx-auto w-full max-w-xl lg:mr-0">
      <div className="relative">
        <div
          aria-hidden
          className="overflow-hidden rounded-[1.75rem] bg-neutral-950 text-white shadow-2xl shadow-primary/20 ring-1 ring-black/10"
        >
          <div className="flex items-center justify-between gap-3 px-5 py-4">
            <div className="min-w-0">
              <p className="truncate font-semibold">{person?.name ?? "Your lawyer"}</p>
              <p className="truncate text-sm text-white/70">30-minute call</p>
            </div>
            <span className="rounded-full bg-white/10 px-3 py-1 font-medium tabular-nums">
              24:18 left
            </span>
          </div>
          <div className="relative mx-3 aspect-[4/3] overflow-hidden rounded-2xl bg-neutral-800">
            {person?.photoFileId ? (
              // eslint-disable-next-line @next/next/no-img-element -- served by our own API
              <img
                src={`/api/public/files/${person.photoFileId}`}
                alt=""
                className="size-full object-cover object-[50%_25%]"
              />
            ) : (
              <div className="grid size-full place-items-center">
                <Picture
                  fileId={null}
                  name={person?.name ?? "Lawyer"}
                  round
                  className="size-24 border-white/20 bg-white/10 text-2xl text-white"
                />
              </div>
            )}
            <div className="absolute right-3 bottom-3 grid aspect-[3/4] w-24 place-items-center rounded-xl border border-white/20 bg-neutral-700 text-xs text-white/80 sm:w-28">
              You
            </div>
          </div>
          <div className="flex items-center justify-center gap-4 px-4 py-5">
            <span className="grid size-12 place-items-center rounded-full bg-white/15">
              <Mic className="size-5" />
            </span>
            <span className="grid size-12 place-items-center rounded-full bg-white/15">
              <Video className="size-5" />
            </span>
            <span className="grid size-12 place-items-center rounded-full bg-red-600">
              <PhoneOff className="size-5" />
            </span>
          </div>
        </div>

        {firm ? (
          <div className="relative mt-4 grid gap-2 rounded-2xl border bg-card p-4 text-card-foreground shadow-xl sm:absolute sm:top-[calc(100%-1.75rem)] sm:-left-10 sm:mt-0 sm:w-[19rem]">
            <p className="text-sm text-muted-foreground">
              {firm.individual ? "Practising on their own" : firm.name}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <RegulatorBadge regulator={firm.regulator} iaaLevel={firm.iaaLevel} />
              {firm.online > 0 ? <OnlineBadge /> : null}
            </div>
            {firm.fromPence !== null ? (
              <p className="flex items-baseline justify-between gap-3 border-t pt-2">
                <span className="text-sm text-muted-foreground">Calls from</span>
                <strong className="font-heading text-2xl font-medium tabular-nums">
                  {formatPounds(firm.fromPence)}
                </strong>
              </p>
            ) : null}
            <p className="text-sm text-muted-foreground">
              Charged only once you are both in the call.
            </p>
            <Link
              href={`/firms/${firm.slug}`}
              className="text-sm font-medium text-primary underline-offset-4 outline-none after:absolute after:inset-0 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {firm.individual ? `See ${person?.name ?? "their"} profile` : `See ${firm.name}`}
            </Link>
          </div>
        ) : null}
      </div>
      <figcaption className="mt-4 text-sm text-muted-foreground sm:ml-auto sm:max-w-[15rem] sm:text-right">
        What a call looks like. The time left counts down; the call ends by itself.
      </figcaption>
    </figure>
  );
}

/** A large photo of a listed lawyer with their real next free time and price. */
function BookingPreview({ booking }: { booking: Featured }) {
  if (!booking) return null;
  const { firm, person } = booking;
  return (
    <div className="relative">
      <div className="relative aspect-[4/5] overflow-hidden rounded-[2rem] bg-muted sm:aspect-[5/5] lg:aspect-[4/5]">
        {person?.photoFileId ? (
          // eslint-disable-next-line @next/next/no-img-element -- served by our own API
          <img
            src={`/api/public/files/${person.photoFileId}`}
            alt={person.name}
            className="size-full object-cover object-[50%_20%]"
          />
        ) : (
          <div className="grid size-full place-items-center">
            <Picture
              fileId={null}
              name={person?.name ?? firm.name}
              round
              className="size-32 text-3xl"
            />
          </div>
        )}
      </div>
      <div className="relative mx-4 -mt-24 grid gap-3 rounded-2xl border bg-card p-5 shadow-xl sm:absolute sm:right-6 sm:bottom-6 sm:left-6 sm:mx-0 sm:mt-0">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="truncate text-lg font-semibold">{person?.name ?? firm.name}</p>
            <p className="truncate text-sm text-muted-foreground">
              {firm.individual ? firm.areas.join(", ") : firm.name}
            </p>
          </div>
          <RegulatorBadge regulator={firm.regulator} iaaLevel={firm.iaaLevel} />
        </div>
        <div className="flex flex-wrap items-end justify-between gap-3 border-t pt-3">
          {firm.nextAvailable ? (
            <p className="text-sm text-muted-foreground">
              Next free
              <strong className="block text-base font-semibold text-foreground">
                {formatDayTime(firm.nextAvailable)}
              </strong>
            </p>
          ) : null}
          {firm.fromPence !== null ? (
            <p className="text-right text-sm text-muted-foreground">
              from
              <strong className="block font-heading text-2xl leading-tight font-medium text-foreground tabular-nums">
                {formatPounds(firm.fromPence)}
              </strong>
            </p>
          ) : null}
        </div>
        <Link
          href={`/firms/${firm.slug}/book`}
          className={buttonVariants({ size: "touch", className: "w-full" })}
        >
          Book a time
        </Link>
      </div>
    </div>
  );
}
