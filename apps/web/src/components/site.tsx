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
    <header className="border-b bg-background/90 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-2 px-4 sm:px-6">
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
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t">
      <div className="mx-auto grid w-full max-w-5xl gap-5 px-4 py-8 text-sm sm:px-6">
        <p className="max-w-2xl text-muted-foreground">
          <strong className="text-foreground">
            Get A Lawyer is a marketplace, not a law firm.
          </strong>{" "}
          Legal advice is given by the regulated firm you choose, and your contract is with that
          firm.
        </p>
        <nav aria-label="Legal" className="flex flex-wrap gap-x-5 gap-y-2">
          {PUBLIC_LEGAL.map((key) => (
            <Link key={key} href={`/legal/${key}`} className="underline-offset-4 hover:underline">
              {LEGAL_LABELS[key]}
            </Link>
          ))}
          <Link href="/portal/signup" className="underline-offset-4 hover:underline">
            Join as a law firm
          </Link>
          <Link href="/portal/login" className="underline-offset-4 hover:underline">
            Firm log in
          </Link>
        </nav>
        <SafetyNote />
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
      <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 sm:px-6">
        {children}
      </main>
      <SiteFooter />
      <CookieBanner />
    </div>
  );
}
