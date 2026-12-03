import Link from "next/link";
import { BadgeCheck, CalendarClock, ChevronRight, Search, Video } from "lucide-react";
import type { HomeDto } from "@gal/shared";
import { publicApi } from "@/lib/server-api";
import { OnlineBadge } from "@/components/firm-card";
import { SelectField, TextField } from "@/components/form";
import { Button, buttonVariants } from "@/components/ui/button";

const STEPS = [
  {
    icon: Search,
    title: "1. Find a firm",
    text: "Search by area of law, language and place. Every firm is checked against the SRA register.",
  },
  {
    icon: Video,
    title: "2. Talk now or book",
    text: "Speak to a lawyer who is online by video in minutes, or pick a time by video, phone or in person.",
  },
  {
    icon: BadgeCheck,
    title: "3. Pay the price you saw",
    text: "The price is shown before you start. No hidden fees for you, ever.",
  },
];

export default async function HomePage() {
  const home = await publicApi<HomeDto>("/home");
  const areas = home?.areas ?? [];
  const online = home?.onlineLawyers ?? 0;

  return (
    <>
      <section className="grid gap-6 py-10 sm:py-16">
        <div>
          {online > 0 ? (
            <Link href="/find?online=1" className="inline-block rounded-full">
              <OnlineBadge count={online} />
            </Link>
          ) : (
            <p className="inline-flex h-6 items-center gap-1.5 rounded-full bg-secondary px-2.5 text-xs font-medium">
              <CalendarClock className="size-3.5" aria-hidden />
              {home && home.firms > 0
                ? `${home.firms} verified firms taking bookings`
                : "Verified UK law firms"}
            </p>
          )}
          <h1 className="mt-4 max-w-2xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
            Talk to a verified UK law firm, at a price you see first.
          </h1>
          <p className="mt-4 max-w-xl text-lg text-muted-foreground">
            Speak to a lawyer by video in minutes, or book a time that suits you.
          </p>
        </div>
        <form
          action="/find"
          method="get"
          aria-label="Find a lawyer"
          className="grid max-w-2xl gap-4 rounded-xl border bg-card p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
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
      </section>

      <section aria-labelledby="how-heading" className="grid gap-4 pb-12">
        <h2 id="how-heading" className="text-xl font-semibold tracking-tight">
          How it works
        </h2>
        <ol className="grid gap-4 sm:grid-cols-3">
          {STEPS.map((step) => (
            <li key={step.title} className="rounded-xl border bg-card p-5">
              <step.icon className="size-5 text-primary" aria-hidden />
              <h3 className="mt-3 font-medium">{step.title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {areas.length > 0 ? (
        <section aria-labelledby="areas-heading" className="grid gap-4 pb-12">
          <h2 id="areas-heading" className="text-xl font-semibold tracking-tight">
            Areas of law
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {areas.map((area) => (
              <li key={area.slug}>
                <Link
                  href={`/${area.slug}-lawyer`}
                  className="flex min-h-14 items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 font-medium transition-colors hover:border-primary/50"
                >
                  {area.name}
                  <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section
        aria-labelledby="firms-heading"
        className="grid gap-3 rounded-xl border bg-secondary p-5 sm:grid-cols-[1fr_auto] sm:items-center"
      >
        <div>
          <h2 id="firms-heading" className="font-semibold">
            Are you a law firm?
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Nothing to pay up front. You pay a fee only when we bring you a new client.
          </p>
        </div>
        <Link href="/portal/signup" className={buttonVariants({ size: "touch" })}>
          Join as a law firm
        </Link>
      </section>
    </>
  );
}
