import Link from "next/link";
import {
  BadgeCheck,
  CalendarClock,
  ChevronRight,
  CreditCard,
  MapPin,
  ShieldCheck,
  Video,
} from "lucide-react";
import type { DirectoryDto, HomeDto } from "@gal/shared";
import { formatDayTime, formatPounds } from "@/lib/format";
import { publicApi } from "@/lib/server-api";
import { OnlineBadge, Picture } from "@/components/firm-card";
import { SelectField, TextField } from "@/components/form";
import { Button, buttonVariants } from "@/components/ui/button";

const PROMISES = [
  {
    icon: BadgeCheck,
    title: "Every firm is checked",
    text: "We look each firm up on the SRA register and confirm it before it is listed.",
  },
  {
    icon: CreditCard,
    title: "The price you see is the price you pay",
    text: "Fixed prices, shown before you start. We never add a fee for you.",
  },
  {
    icon: ShieldCheck,
    title: "No call, no charge",
    text: "For a talk-now call your card is only charged once you and the lawyer are both in the call.",
  },
];

const STEPS = [
  {
    title: "Tell us what it is about",
    text: "Pick an area of law and, if you like, where you are. You see firms with their prices and when they are next free.",
  },
  {
    title: "Choose how to talk",
    text: "Talk to a lawyer who is online now, or pick a time by video, phone or in person.",
  },
  {
    title: "Get advice from the firm",
    text: "The lawyer advises you directly. Afterwards you get a receipt and a link to your booking.",
  },
];

const QUESTIONS = [
  {
    q: "Is Get A Lawyer a law firm?",
    a: "No. We are a marketplace. The advice comes from the regulated firm you choose, and your contract is with that firm.",
  },
  {
    q: "What does it cost?",
    a: "Each firm sets fixed prices for a 15, 30 or 60-minute call and for its appointments. You see the price before you give any card details, and you pay nothing on top.",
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

export default async function HomePage() {
  const [home, directory] = await Promise.all([
    publicApi<HomeDto>("/home"),
    publicApi<DirectoryDto>("/directory"),
  ]);
  const areas = home?.areas ?? [];
  const online = home?.onlineLawyers ?? 0;
  const firms = directory?.firms.slice(0, 3) ?? [];

  return (
    <>
      <section className="grid items-center gap-10 py-10 sm:py-16 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="grid gap-6">
          <h1 className="text-4xl leading-[1.08] font-bold tracking-tight text-balance sm:text-5xl lg:text-[3.5rem]">
            Talk to a lawyer today, at a price you see first.
          </h1>
          <p className="max-w-xl text-lg text-muted-foreground">
            Verified UK law firms with fixed prices. Speak to a lawyer by video in minutes, or book
            a time by video, phone or in person.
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
          <p className="text-sm text-muted-foreground">
            Get A Lawyer is a marketplace, not a law firm. Not for emergencies: call 999.
          </p>
        </div>

        {firms.length > 0 ? (
          <aside
            aria-label="Firms you can book now"
            className="rounded-3xl border bg-secondary/60 p-3 sm:p-4"
          >
            <div className="flex items-center justify-between gap-3 px-2 pb-3">
              <p className="text-sm font-medium">
                {online > 0 ? "Ready to talk" : "Next free appointments"}
              </p>
              {online > 0 ? (
                <OnlineBadge count={online} />
              ) : (
                <p className="text-sm text-muted-foreground">
                  {home?.firms ?? firms.length} verified firms
                </p>
              )}
            </div>
            <ul className="grid gap-2">
              {firms.map((firm) => (
                <li
                  key={firm.slug}
                  className="relative flex items-center gap-3 rounded-2xl border bg-card p-3 shadow-sm transition-colors focus-within:ring-3 focus-within:ring-ring/50 hover:border-primary/50"
                >
                  <Picture fileId={firm.logoFileId} name={firm.name} className="size-12" />
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/firms/${firm.slug}`}
                      className="block truncate font-semibold outline-none after:absolute after:inset-0"
                    >
                      {firm.name}
                    </Link>
                    <p className="flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
                      {firm.town ? (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="size-3.5" aria-hidden />
                          {firm.town}
                        </span>
                      ) : null}
                      {firm.online > 0 ? (
                        <span className="font-medium text-ok">Online now</span>
                      ) : firm.nextAvailable ? (
                        <span className="inline-flex items-center gap-1">
                          <CalendarClock className="size-3.5" aria-hidden />
                          {formatDayTime(firm.nextAvailable)}
                        </span>
                      ) : null}
                    </p>
                  </div>
                  {firm.fromPence !== null ? (
                    <p className="text-right text-sm text-muted-foreground">
                      from
                      <strong className="block font-heading text-lg leading-tight text-foreground tabular-nums">
                        {formatPounds(firm.fromPence)}
                      </strong>
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
            <Link
              href="/find"
              className={buttonVariants({
                variant: "ghost",
                className: "mt-2 h-11 w-full justify-between px-3",
              })}
            >
              See all firms
              <ChevronRight aria-hidden />
            </Link>
          </aside>
        ) : null}
      </section>

      <section aria-label="What you can rely on" className="border-y py-8">
        <ul className="grid gap-6 sm:grid-cols-3">
          {PROMISES.map((promise) => (
            <li key={promise.title} className="flex gap-3">
              <promise.icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
              <div>
                <h2 className="font-sans text-base font-semibold">{promise.title}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{promise.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="ways-heading" className="grid gap-6 py-14">
        <div>
          <h2 id="ways-heading" className="text-3xl font-bold tracking-tight">
            Two ways to get advice
          </h2>
          <p className="mt-2 max-w-xl text-muted-foreground">
            Both are with a regulated lawyer, and both show the price before you start.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <article className="grid content-start gap-4 rounded-2xl bg-primary p-6 text-primary-foreground">
            <Video className="size-6" aria-hidden />
            <h3 className="font-heading text-2xl font-semibold">Talk now</h3>
            <p className="text-primary-foreground/85">
              Pick a lawyer who is online and start a video call, usually within a few minutes.
            </p>
            <dl className="grid gap-2 border-t border-primary-foreground/20 pt-4 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-primary-foreground/75">Length</dt>
                <dd className="font-medium">15, 30 or 60 minutes</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-primary-foreground/75">How</dt>
                <dd className="font-medium">Video call</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-primary-foreground/75">Payment</dt>
                <dd className="text-right font-medium">Charged when the call starts</dd>
              </div>
            </dl>
            <Link
              href="/find?online=1"
              className={buttonVariants({
                variant: "secondary",
                size: "touch",
                className: "mt-1 w-fit",
              })}
            >
              See who is online
            </Link>
          </article>
          <article className="grid content-start gap-4 rounded-2xl border bg-card p-6">
            <CalendarClock className="size-6 text-primary" aria-hidden />
            <h3 className="font-heading text-2xl font-semibold">Book a time</h3>
            <p className="text-muted-foreground">
              Choose a service and a free slot that suits you. Some first calls are free.
            </p>
            <dl className="grid gap-2 border-t pt-4 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Length</dt>
                <dd className="font-medium">15 minutes to 2 hours</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">How</dt>
                <dd className="font-medium">Video, phone or in person</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Payment</dt>
                <dd className="text-right font-medium">Paid, deposit or free, shown first</dd>
              </div>
            </dl>
            <Link
              href="/find"
              className={buttonVariants({ size: "touch", className: "mt-1 w-fit" })}
            >
              Find a firm
            </Link>
          </article>
        </div>
      </section>

      <section
        aria-labelledby="how-heading"
        className="grid gap-8 pb-14 lg:grid-cols-[0.8fr_1.2fr]"
      >
        <div>
          <h2 id="how-heading" className="text-3xl font-bold tracking-tight">
            How it works
          </h2>
          <p className="mt-2 max-w-sm text-muted-foreground">
            Three steps, no account to create. You only give your name, email and phone when you
            book.
          </p>
        </div>
        <ol className="grid gap-0">
          {STEPS.map((step, index) => (
            <li key={step.title} className="flex gap-4 border-t py-5 first:border-t-0 first:pt-0">
              <span
                aria-hidden
                className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary font-heading font-semibold text-secondary-foreground"
              >
                {index + 1}
              </span>
              <div>
                <h3 className="font-semibold">{step.title}</h3>
                <p className="mt-1 text-muted-foreground">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {areas.length > 0 ? (
        <section aria-labelledby="areas-heading" className="grid gap-6 pb-14">
          <h2 id="areas-heading" className="text-3xl font-bold tracking-tight">
            What do you need help with?
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {areas.map((area) => (
              <li key={area.slug}>
                <Link
                  href={`/${area.slug}-lawyer`}
                  className="group flex h-full flex-col gap-2 rounded-2xl border bg-card p-5 outline-none transition-colors hover:border-primary/50 focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <span className="flex items-center justify-between gap-3 font-heading text-lg font-semibold">
                    {area.name}
                    <ChevronRight
                      className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                      aria-hidden
                    />
                  </span>
                  {area.intro ? (
                    <span className="line-clamp-3 text-sm text-muted-foreground">{area.intro}</span>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section
        aria-labelledby="faq-heading"
        className="grid gap-8 pb-14 lg:grid-cols-[0.8fr_1.2fr]"
      >
        <h2 id="faq-heading" className="text-3xl font-bold tracking-tight">
          Questions people ask
        </h2>
        <div className="divide-y rounded-2xl border bg-card">
          {QUESTIONS.map((item) => (
            <details key={item.q} className="group">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-5 py-3 font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
                {item.q}
                <ChevronRight
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"
                  aria-hidden
                />
              </summary>
              <p className="px-5 pb-4 text-muted-foreground">{item.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section
        aria-labelledby="firms-heading"
        className="grid gap-5 rounded-3xl bg-foreground p-6 text-background sm:p-10 lg:grid-cols-[1fr_auto] lg:items-center"
      >
        <div>
          <h2 id="firms-heading" className="text-2xl font-bold tracking-tight sm:text-3xl">
            Run a law firm? Get new clients without paying up front.
          </h2>
          <p className="mt-2 max-w-xl text-background/75">
            Listing is free. You set your own prices and hours, clients pay your firm directly
            through Stripe, and you pay a fee only when we bring you a new client.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            href="/portal/signup"
            className={buttonVariants({ variant: "secondary", size: "touch" })}
          >
            Join as a law firm
          </Link>
          <Link
            href="/portal/login"
            className={buttonVariants({
              variant: "ghost",
              size: "touch",
              className: "text-background hover:bg-background/10 hover:text-background",
            })}
          >
            Firm log in
          </Link>
        </div>
      </section>
    </>
  );
}
