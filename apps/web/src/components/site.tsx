import Link from "next/link";
import { LEGAL_LABELS } from "@gal/shared";
import { Brand, SafetyNote } from "./brand";
import { CookieBanner } from "./cookie-banner";
import { ThemeToggle } from "./theme";
import { buttonVariants } from "./ui/button";

/** Legal pages a visitor can read, in footer order (C-26). */
export const PUBLIC_LEGAL = ["terms", "privacy", "cookies", "fees", "complaints"] as const;

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-2 px-4 sm:px-6">
        <Brand />
        <nav aria-label="Main" className="flex items-center gap-1">
          <Link
            href="/find"
            className={buttonVariants({ variant: "ghost", className: "h-10 px-3" })}
          >
            Find a lawyer
          </Link>
          <Link
            href="/portal/login"
            className={buttonVariants({
              variant: "ghost",
              className: "hidden h-10 px-3 sm:inline-flex",
            })}
          >
            Firm log in
          </Link>
          <ThemeToggle />
          <Link
            href="/portal/signup"
            className={buttonVariants({ className: "ml-1 hidden h-10 px-4 md:inline-flex" })}
          >
            Join as a firm
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  const link = "underline-offset-4 hover:underline";
  return (
    <footer className="mt-16 border-t bg-card">
      <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-10 text-sm sm:px-6 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div className="grid content-start gap-3">
          <Brand />
          <p className="max-w-xs text-muted-foreground">
            <strong className="text-foreground">A marketplace, not a law firm.</strong> Legal advice
            is given by the regulated firm you choose, and your contract is with that firm.
          </p>
        </div>
        <nav aria-label="For clients" className="grid content-start gap-2.5">
          <p className="font-semibold">For clients</p>
          <Link href="/find" className={link}>
            Find a lawyer
          </Link>
          <Link href="/find?online=1" className={link}>
            Talk to a lawyer now
          </Link>
          <Link href="/legal/fees" className={link}>
            {LEGAL_LABELS.fees}
          </Link>
          <Link href="/legal/complaints" className={link}>
            {LEGAL_LABELS.complaints}
          </Link>
        </nav>
        <nav aria-label="For law firms" className="grid content-start gap-2.5">
          <p className="font-semibold">For law firms</p>
          <Link href="/portal/signup" className={link}>
            Join as a law firm
          </Link>
          <Link href="/portal/login" className={link}>
            Firm log in
          </Link>
        </nav>
        <nav aria-label="Legal" className="grid content-start gap-2.5">
          <p className="font-semibold">Legal</p>
          {PUBLIC_LEGAL.filter((key) => key !== "fees" && key !== "complaints").map((key) => (
            <Link key={key} href={`/legal/${key}`} className={link}>
              {LEGAL_LABELS[key]}
            </Link>
          ))}
        </nav>
      </div>
      <div className="border-t">
        <div className="mx-auto w-full max-w-6xl px-4 py-4 sm:px-6">
          <SafetyNote />
        </div>
      </div>
    </footer>
  );
}

/** The frame of every public page. */
export function SiteShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-background focus:px-3 focus:py-2 focus:ring-3 focus:ring-ring/50"
      >
        Skip to the main content
      </a>
      <SiteHeader />
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6">
        {children}
      </main>
      <SiteFooter />
      <CookieBanner />
    </div>
  );
}
