"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { Button } from "./ui/button";

const NAME = "gal_cookie_choice";
const SIX_MONTHS = 60 * 60 * 24 * 182;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const read = (): string | null =>
  document.cookie
    .split("; ")
    .find((part) => part.startsWith(`${NAME}=`))
    ?.slice(NAME.length + 1) ?? null;

function save(choice: "all" | "essential"): void {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${NAME}=${choice}; Max-Age=${SIX_MONTHS}; Path=/; SameSite=Lax${secure}`;
  for (const listener of listeners) listener();
}

/**
 * Asks once and remembers the answer for six months (C-26). Only essential cookies are set
 * today; the answer is kept so that nothing optional is ever switched on without a yes.
 */
export function CookieBanner() {
  // "answered" on the server, so the banner never flashes for people who already chose.
  const choice = useSyncExternalStore(subscribe, read, () => "answered");
  if (choice !== null) return null;
  return (
    <section
      aria-label="Cookies"
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-card shadow-lg"
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:px-6">
        <p className="flex-1 text-sm">
          We use cookies that the site needs to work. With your OK we would also use cookies that
          help us improve it.{" "}
          <Link href="/legal/cookies" className="font-medium underline underline-offset-4">
            About cookies
          </Link>
        </p>
        <div className="flex gap-2">
          <Button variant="outline" size="touch" onClick={() => save("essential")}>
            Essential only
          </Button>
          <Button size="touch" onClick={() => save("all")}>
            Accept all
          </Button>
        </div>
      </div>
    </section>
  );
}
