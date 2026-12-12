import Link from "next/link";
import { LEGAL_LABELS } from "@gal/shared";
import { Brand, SafetyNote } from "./brand";
import { CookieBanner } from "./cookie-banner";
import { ThemeToggle } from "./theme";
import { buttonVariants } from "./ui/button";
import { cn } from "@/lib/utils";

/** Legal pages a visitor can read, in footer order (C-26). */
export const PUBLIC_LEGAL = ["terms", "privacy", "cookies", "fees", "complaints"] as const;

export function SiteHeader() {
  return (
    <header className="fixed inset-x-0 top-3 z-40 sm:top-4">
      <div className="container-site">
        <div className="glass flex h-14 w-full items-center justify-between gap-2 rounded-full pr-1.5 pl-4 sm:pl-5">
          <Brand />
          <nav aria-label="Main" className="flex items-center gap-0.5">
            <Link
              href="/find"
              className={buttonVariants({ variant: "ghost", className: "h-11 px-3 sm:px-4" })}
            >
              Find a lawyer
            </Link>
            <Link
              href="/portal/login"
              className={buttonVariants({
                variant: "ghost",
                className: "hidden h-11 px-4 sm:inline-flex",
              })}
            >
              Firm log in
            </Link>
            <ThemeToggle />
            <Link
              href="/portal/signup"
              className={buttonVariants({ className: "ml-1 hidden h-11 px-5 md:inline-flex" })}
            >
              Join as a firm
            </Link>
          </nav>
        </div>
      </div>
    </header>
  );
}

/** Where visitors can write to us: the address our emails come from. */
const contactEmail = process.env.MAIL_FROM?.match(/<([^>]+)>/)?.[1] ?? null;

export function SiteFooter() {
  const link = "underline-offset-4 hover:underline";
  return (
    <footer className="grain relative mt-24 overflow-hidden border-t bg-ink text-ink-foreground [--muted-foreground:oklch(0.78_0.02_165)] [--foreground:var(--ink-foreground)] [--border:oklch(1_0_0/10%)]">
      <div aria-hidden className="blob -top-40 left-1/2 size-[36rem] -translate-x-1/2 opacity-25" />
      <div className="container-site relative grid gap-10 py-16 text-[0.9375rem] md:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr]">
        <div className="grid content-start gap-4">
          <Brand />
          <p className="max-w-sm text-muted-foreground">
            <strong className="text-foreground">A marketplace, not a law firm.</strong> Legal advice
            is given by the regulated firm or lawyer you choose, and your contract is with them.
          </p>
          <p className="max-w-sm text-muted-foreground">
            Every firm and lawyer listed is regulated by the SRA, the Bar Standards Board, CILEx
            Regulation or the IAA. Each card shows which, with a link to their register entry.
          </p>
        </div>
        <nav aria-label="For clients" className="grid content-start gap-3">
          <p className="eyebrow text-muted-foreground">[ For clients ]</p>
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
          <p className="eyebrow text-muted-foreground">[ For firms and lawyers ]</p>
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
          <p className="eyebrow text-muted-foreground">[ Help and complaints ]</p>
          <p className="text-muted-foreground">
            Unhappy with the advice? Complain to the firm or lawyer first, then the Legal Ombudsman.{" "}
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
      <div className="relative border-t">
        <div className="container-site flex flex-wrap items-center justify-between gap-3 py-5">
          <SafetyNote />
          <p className="text-sm text-muted-foreground">
            Get A Lawyer is not a law firm and gives no legal advice.
          </p>
        </div>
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
      <div aria-hidden className="h-20 sm:h-22" />
      <main id="main" className={contained ? "container-site flex-1" : "w-full flex-1"}>
        {children}
      </main>
      <SiteFooter />
      <CookieBanner />
    </div>
  );
}
