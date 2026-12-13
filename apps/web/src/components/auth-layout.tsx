"use client";

import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { Brand, SafetyNote } from "./brand";
import { ThemeToggle } from "./theme";

/**
 * The frame around sign-up, login and invite pages: soft washes behind a single card. Login
 * pages draw their own two-panel layout, so they get the full width.
 */
export function AuthLayout({ children }: { children: React.ReactNode }) {
  const login = usePathname().endsWith("/login");
  return (
    <div className="relative isolate flex min-h-dvh flex-col">
      <div aria-hidden className="washes pointer-events-none fixed inset-0 -z-10" />
      <header className="flex h-16 items-center justify-between px-4 sm:px-6 lg:px-8">
        <Brand />
        <ThemeToggle />
      </header>
      <main
        className={cn(
          "mx-auto flex w-full flex-1 flex-col justify-center px-4 py-8",
          login ? "max-w-6xl sm:px-6 lg:px-8" : "max-w-md",
        )}
      >
        {login ? children : <div className="card-premium p-6 sm:p-9">{children}</div>}
      </main>
      <footer className="px-4 py-5 text-center sm:px-6">
        <SafetyNote className="text-xs" />
      </footer>
    </div>
  );
}

export function AuthHeading({
  title,
  accent,
  children,
}: {
  title: string;
  /** A closing phrase in the italic serif, as on the public site. */
  accent?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="mb-7">
      <h1 className="heading text-[2.25rem] leading-[1.05] sm:text-[2.75rem]">
        {title}
        {accent ? (
          <>
            {" "}
            <span className="accent">{accent}</span>
          </>
        ) : null}
      </h1>
      {children ? <p className="mt-3 text-[0.9375rem] text-muted-foreground">{children}</p> : null}
    </div>
  );
}
