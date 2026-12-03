import Link from "next/link";
import { BadgeCheck, CalendarClock, Video } from "lucide-react";
import { Brand, SafetyNote } from "@/components/brand";
import { ThemeToggle } from "@/components/theme";
import { buttonVariants } from "@/components/ui/button";

const POINTS = [
  {
    icon: BadgeCheck,
    title: "Verified firms",
    text: "Every firm is checked against the SRA register before it is listed.",
  },
  {
    icon: Video,
    title: "Talk now",
    text: "Speak to a lawyer who is online, by video, in minutes.",
  },
  {
    icon: CalendarClock,
    title: "Or book a time",
    text: "Video, phone or in person, with the price shown up front.",
  },
];

export default function HomePage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-4 sm:px-6">
        <Brand />
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <Link
            href="/portal/login"
            className={buttonVariants({ variant: "ghost", className: "h-10 px-3" })}
          >
            Firm log in
          </Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 sm:px-6">
        <section className="py-14 sm:py-24">
          <h1 className="max-w-2xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
            Talk to a verified UK law firm, at a price you see first.
          </h1>
          <p className="mt-4 max-w-xl text-lg text-muted-foreground">
            Get A Lawyer is a marketplace, not a law firm. The advice comes from regulated firms.
          </p>
          <div className="mt-8 rounded-xl border bg-card p-5 sm:max-w-md">
            <p className="font-medium">Are you a law firm?</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Nothing to pay up front. You pay a fee only when we bring you a new client.
            </p>
            <Link
              href="/portal/signup"
              className={buttonVariants({ size: "touch", className: "mt-4 w-full" })}
            >
              Join as a law firm
            </Link>
          </div>
        </section>
        <section className="grid gap-4 pb-16 sm:grid-cols-3" aria-label="How it works">
          {POINTS.map((point) => (
            <div key={point.title} className="rounded-xl border bg-card p-5">
              <point.icon className="size-5 text-primary" aria-hidden />
              <h2 className="mt-3 font-medium">{point.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{point.text}</p>
            </div>
          ))}
        </section>
      </main>
      <footer className="border-t">
        <div className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6">
          <SafetyNote />
        </div>
      </footer>
    </div>
  );
}
