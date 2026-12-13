import Link from "next/link";
import { LEGAL_LABELS } from "@gal/shared";
import { Brand, SafetyNote } from "./brand";
import { CookieBanner } from "./cookie-banner";
import { HeaderBar } from "./header-bar";
import { ThemeToggle } from "./theme";
import { buttonVariants } from "./ui/button";
import { cn } from "@/lib/utils";

/** Legal pages a visitor can read, in footer order (C-26). */
export const PUBLIC_LEGAL = ["terms", "privacy", "cookies", "fees", "complaints"] as const;

const NAV = [
  { href: "/find", label: "Find a lawyer" },
  { href: "/find?online=1", label: "Talk now" },
  { href: "/legal/fees", label: "How fees work" },
  { href: "/portal/login", label: "Firm log in" },
];

export function SiteHeader() {
  return (
    <HeaderBar>
      <div className="container-site grid h-18 grid-cols-[1fr_auto] items-center gap-3 md:grid-cols-[1fr_auto_1fr]">
        <Brand />
        <nav aria-label="Main" className="hidden md:block">
          <ul className="flex items-center gap-0.5 rounded-full bg-muted p-1 ring-1 ring-border">
            {NAV.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="inline-flex h-9 items-center rounded-full px-4 text-[0.9375rem] font-medium text-foreground/80 transition-colors outline-none hover:bg-card hover:text-foreground hover:shadow-sm focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex items-center justify-end gap-1.5">
          <ThemeToggle />
          <Link href="/find" className={buttonVariants({ className: "h-11 px-5 md:hidden" })}>
            Find a lawyer
          </Link>
          <Link
            href="/portal/signup"
            className={buttonVariants({ className: "hidden h-11 px-5 md:inline-flex" })}
          >
            Join as a firm
          </Link>
        </div>
      </div>
    </HeaderBar>
  );
}

/** Where visitors can write to us: the address our emails come from. */
const contactEmail = process.env.MAIL_FROM?.match(/<([^>]+)>/)?.[1] ?? null;

export function SiteFooter() {
  const link = "text-muted-foreground underline-offset-4 hover:text-foreground hover:underline";
  return (
    <footer className="relative isolate mt-24 overflow-hidden pt-16 pb-6">
      <div
        aria-hidden
        className="washes absolute inset-0 -z-10 [mask-image:linear-gradient(to_bottom,transparent,black_35%)]"
      />
      <div className="container-site relative">
        <div className="card-premium overflow-hidden">
          <div className="grid gap-10 p-6 text-[0.9375rem] sm:p-10 md:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr]">
            <div className="grid content-start gap-4">
              <Brand />
              <p className="max-w-sm text-muted-foreground">
                <strong className="text-foreground">A marketplace, not a law firm.</strong> Legal
                advice is given by the regulated firm or lawyer you choose, and your contract is
                with them.
              </p>
              <p className="max-w-sm text-muted-foreground">
                Every firm and lawyer listed is regulated by the SRA, the Bar Standards Board, CILEx
                Regulation or the IAA. Each card shows which, with a link to their register entry.
              </p>
            </div>
            <nav aria-label="For clients" className="grid content-start gap-3">
              <p className="eyebrow">For clients</p>
              <Link href="/find" className={link}>
                Find a lawyer
              </Link>
              <Link href="/find?online=1" className={link}>
                Talk to a lawyer now
              </Link>
              <Link href="/legal/fees" className={link}>
                {LEGAL_LABELS.fees}
              </Link>
            </nav>
            <nav aria-label="For lawyers" className="grid content-start gap-3">
              <p className="eyebrow">For firms and lawyers</p>
              <Link href="/portal/signup" className={link}>
                Join as a firm or lawyer
              </Link>
              <Link href="/portal/login" className={link}>
                Firm log in
              </Link>
              {PUBLIC_LEGAL.filter((key) => key !== "fees" && key !== "complaints").map((key) => (
                <Link key={key} href={`/legal/${key}`} className={link}>
                  {LEGAL_LABELS[key]}
                </Link>
              ))}
            </nav>
            <div className="grid content-start gap-3">
              <p className="eyebrow">Help and complaints</p>
              <p className="text-muted-foreground">
                Unhappy with the advice? Complain to the firm or lawyer first, then the Legal
                Ombudsman.{" "}
                <Link href="/legal/complaints" className={cn(link, "text-foreground underline")}>
                  {LEGAL_LABELS.complaints}
                </Link>
              </p>
              {contactEmail ? (
                <p className="text-muted-foreground">
                  A problem with a booking or payment?{" "}
                  <a
                    href={`mailto:${contactEmail}`}
                    className="text-foreground underline underline-offset-4"
                  >
                    {contactEmail}
                  </a>
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t px-6 py-5 sm:px-10">
            <SafetyNote />
            <p className="text-sm text-muted-foreground">
              Get A Lawyer is not a law firm and gives no legal advice.
            </p>
          </div>
        </div>
        <p
          aria-hidden
          className="heading pointer-events-none mt-6 text-center text-[clamp(4rem,14vw,12rem)] leading-[0.8] text-foreground/[0.06] select-none"
        >
          Get A Lawyer
        </p>
      </div>
    </footer>
  );
}

/** The frame of every public page. */
export function SiteShell({
  children,
  contained = true,
}: {
  children: React.ReactNode;
  /** False for the home page, whose sections each set their own container or go edge to edge. */
  contained?: boolean;
}) {
  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip text-[1.0625rem]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-background focus:px-3 focus:py-2 focus:ring-3 focus:ring-ring/50"
      >
        Skip to the main content
      </a>
      <SiteHeader />
      {/* Room for the floating header; the home hero pulls up underneath it. */}
      <div aria-hidden className="h-18" />
      <main id="main" className={contained ? "container-site flex-1" : "w-full flex-1"}>
        {children}
      </main>
      <SiteFooter />
      <CookieBanner />
    </div>
  );
}
