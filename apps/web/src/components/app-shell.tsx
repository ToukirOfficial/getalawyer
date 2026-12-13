"use client";

import { createContext, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Eye, LogOut, type LucideIcon, Menu, Scale } from "lucide-react";
import { type MeDto, type Role, ROLE_LABELS } from "@gal/shared";
import { api } from "@/lib/api";
import { initials } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";
import { Brand, SafetyNote } from "./brand";
import { ErrorState, LoadingBlock } from "./states";
import { ThemeToggle } from "./theme";
import { Button } from "./ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "./ui/sheet";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** The heading the link sits under in the menu. */
  group: string;
  /** Who sees the link. The API still decides who may open the page's data. */
  roles: readonly Role[];
  /** Extra condition, for links that only matter in some states. */
  when?: (me: MeDto) => boolean;
  /** Wording for an individual lawyer, who has no firm around them. */
  individual?: { label?: string; group?: string };
}

const MeContext = createContext<MeDto | null>(null);
const ReloadMeContext = createContext<() => void>(() => undefined);

/** Loads the signed-in person again, after something changed the firm's status. */
export const useReloadMe = (): (() => void) => useContext(ReloadMeContext);

/** The signed-in person. Only used inside the portal and admin shells. */
export function useMe(): MeDto {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe used outside the app shell");
  return me;
}

function NavLinks({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  const longest = items
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];
  const groups = [...new Set(items.map((item) => item.group))];
  return (
    <nav className="grid gap-5" aria-label="Main">
      {groups.map((group) => (
        <div key={group} role="group" aria-label={group} className="grid gap-0.5">
          <p className="flex items-center gap-2 px-3 pb-1.5 text-xs font-medium text-muted-foreground">
            <span className="size-1.5 rounded-full bg-brand" aria-hidden />
            {group}
          </p>
          {items
            .filter((item) => item.group === group)
            .map((item) => {
              const active = item === longest;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 items-center gap-3 rounded-full px-3.5 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                    active
                      ? "chip text-foreground"
                      : "text-muted-foreground hover:bg-card/70 hover:text-foreground",
                  )}
                >
                  <item.icon
                    className={cn("size-4.5 shrink-0", active ? "text-ok" : "")}
                    aria-hidden
                  />
                  {item.label}
                </Link>
              );
            })}
        </div>
      ))}
    </nav>
  );
}

/** A-18: staff are looking at this firm's portal. Always on screen, with the way out. */
function ViewBanner({ me }: { me: MeDto }) {
  const [ending, setEnding] = useState(false);
  if (!me.viewing) return null;
  const end = async () => {
    setEnding(true);
    await api("/admin/impersonate", { method: "DELETE" }).catch(() => undefined);
    window.location.assign(me.firm ? `/admin/firms/${me.firm.id}` : "/admin");
  };
  const until = new Date(me.viewing.endsAt).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  });
  return (
    <div
      role="status"
      className="sticky top-16 z-10 mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/40 bg-primary/10 px-4 py-3 text-sm lg:top-3"
    >
      <p className="flex items-start gap-2">
        <Eye className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <span>
          <span className="font-medium">Read-only view of {me.firm?.name ?? "this firm"}.</span> You
          see what its owner sees. Nothing can be changed. The view ends at {until}.
        </span>
      </p>
      <Button variant="outline" size="touch" className="w-fit" onClick={end} disabled={ending}>
        {ending ? "Ending…" : "End view"}
      </Button>
    </div>
  );
}

/**
 * The frame around every portal and admin page: checks the login, then shows the navigation
 * for the person's role. Someone in the wrong app is sent to their own.
 */
export function AppShell({
  area,
  title,
  nav,
  redirect,
  children,
}: {
  area: "portal" | "admin";
  title: string;
  nav: NavItem[];
  /** Where to send this person instead of the current page, or null to stay. */
  redirect?: (me: MeDto, pathname: string) => string | null;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  // The portal asks for a firm view too, so staff looking at a firm read-only see it (A-18).
  const {
    data: me,
    error,
    reload,
  } = useApi<MeDto>(area === "portal" ? "/auth/me?area=portal" : "/auth/me");
  const [menuOpen, setMenuOpen] = useState(false);
  const loginPath = `/${area}/login`;

  useEffect(() => {
    if (error?.status === 401) router.replace(loginPath);
    else if (me && me.area !== area) router.replace(`/${me.area}`);
    else if (me) {
      const elsewhere = redirect?.(me, pathname);
      if (elsewhere) router.replace(elsewhere);
    }
  }, [error, me, area, loginPath, router, redirect, pathname]);

  if (error && error.status !== 401) {
    return (
      <div className="mx-auto max-w-md p-6">
        <ErrorState error={error} onRetry={reload} />
      </div>
    );
  }
  if (!me || me.area !== area || redirect?.(me, pathname)) {
    return (
      <div className="mx-auto max-w-md p-6">
        <LoadingBlock />
      </div>
    );
  }

  const individual = me.firm?.accountType === "individual";
  const items = nav
    .filter((item) => item.roles.includes(me.role) && (item.when?.(me) ?? true))
    .map((item) => (individual && item.individual ? { ...item, ...item.individual } : item));
  const workspaceTitle = individual && area === "portal" ? "Lawyer portal" : title;
  const logout = async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => undefined);
    router.replace(loginPath);
  };
  const account = (
    <div className="glass flex items-center gap-3 rounded-2xl p-2.5">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
        {initials(me.name)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{me.name}</p>
        <p className="truncate text-xs text-muted-foreground">
          {individual ? "Individual lawyer" : ROLE_LABELS[me.role]}
        </p>
      </div>
      <Button
        variant="ghost"
        size="icon-lg"
        className="size-11"
        aria-label="Log out"
        onClick={logout}
      >
        <LogOut className="size-4.5" aria-hidden />
      </Button>
    </div>
  );
  const workspace = (
    <div className="glass flex items-center gap-3 rounded-2xl p-2.5">
      <Link
        href={`/${area}`}
        aria-label="Get A Lawyer, dashboard"
        className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <Scale className="size-4.5" aria-hidden />
      </Link>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{me.firm?.name ?? "Get A Lawyer"}</p>
        <p className="truncate text-xs text-muted-foreground">{workspaceTitle}</p>
      </div>
      <ThemeToggle />
    </div>
  );

  return (
    <MeContext.Provider value={me}>
      <ReloadMeContext.Provider value={reload}>
        <div className="relative isolate flex min-h-dvh bg-canvas lg:p-3">
          <div aria-hidden className="washes pointer-events-none fixed inset-0 -z-10 opacity-70" />
          <aside className="sticky top-3 hidden h-[calc(100dvh-1.5rem)] w-64 shrink-0 flex-col gap-5 pr-3 lg:flex">
            {workspace}
            <div className="-m-1 flex-1 overflow-y-auto p-1">
              <NavLinks items={items} />
            </div>
            {account}
          </aside>

          <div className="flex min-w-0 flex-1 flex-col bg-background lg:rounded-[1.75rem] lg:border lg:shadow-premium">
            <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b bg-background/80 px-4 backdrop-blur-xl backdrop-saturate-150 lg:hidden">
              <Brand href={`/${area}`} />
              <div className="flex items-center">
                <ThemeToggle />
                <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
                  <SheetTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-lg"
                        className="size-11"
                        aria-label="Open menu"
                      />
                    }
                  >
                    <Menu className="size-5" aria-hidden />
                  </SheetTrigger>
                  <SheetContent side="right" className="w-72 gap-5 overflow-y-auto bg-canvas p-4">
                    <SheetHeader className="p-0">
                      <SheetTitle>{me.firm?.name ?? title}</SheetTitle>
                    </SheetHeader>
                    <NavLinks items={items} onNavigate={() => setMenuOpen(false)} />
                    <div className="mt-auto">{account}</div>
                  </SheetContent>
                </Sheet>
              </div>
            </header>
            <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
              {me.viewing ? <ViewBanner me={me} /> : null}
              {me.firm?.needsLegal && pathname !== "/portal/legal" ? (
                <p
                  role="status"
                  className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn/40 bg-warn-soft px-4 py-3 text-sm"
                >
                  <span>
                    {me.role === "owner"
                      ? "We have updated our firm terms. Please read and accept the new version."
                      : "We have updated our firm terms. Your firm's owner needs to accept the new version."}
                  </span>
                  <Link
                    href="/portal/legal"
                    className="font-medium text-primary underline underline-offset-4"
                  >
                    Read the new version
                  </Link>
                </p>
              ) : null}
              {children}
            </main>
            <footer className="border-t px-4 py-4 sm:px-6 lg:px-8">
              <SafetyNote className="mx-auto max-w-6xl text-xs" />
            </footer>
          </div>
        </div>
      </ReloadMeContext.Provider>
    </MeContext.Provider>
  );
}

export function PageHeader({
  title,
  accent,
  children,
  action,
}: {
  title: string;
  /** A closing phrase set in the italic serif, as on the public site. */
  accent?: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="heading text-[2rem] leading-[1.05] sm:text-[2.5rem]">
          {title}
          {accent ? (
            <>
              {" "}
              <span className="accent">{accent}</span>
            </>
          ) : null}
        </h1>
        {children ? (
          <p className="mt-2 text-[0.9375rem] text-muted-foreground">{children}</p>
        ) : null}
      </div>
      {action}
    </div>
  );
}
