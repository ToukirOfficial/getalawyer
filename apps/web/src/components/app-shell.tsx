"use client";

import { createContext, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, type LucideIcon, Menu } from "lucide-react";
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
  /** Who sees the link. The API still decides who may open the page's data. */
  roles: readonly Role[];
  /** Extra condition, for links that only matter in some states. */
  when?: (me: MeDto) => boolean;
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
  return (
    <nav className="grid gap-1" aria-label="Main">
      {items.map((item) => {
        const active = item === longest;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors",
              active
                ? "bg-secondary text-secondary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <item.icon className="size-4.5 shrink-0" aria-hidden />
            {item.label}
          </Link>
        );
      })}
    </nav>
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
  children,
}: {
  area: "portal" | "admin";
  title: string;
  nav: NavItem[];
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { data: me, error, reload } = useApi<MeDto>("/auth/me");
  const [menuOpen, setMenuOpen] = useState(false);
  const loginPath = `/${area}/login`;

  useEffect(() => {
    if (error?.status === 401) router.replace(loginPath);
    else if (me && me.area !== area) router.replace(`/${me.area}`);
  }, [error, me, area, loginPath, router]);

  if (error && error.status !== 401) {
    return (
      <div className="mx-auto max-w-md p-6">
        <ErrorState error={error} onRetry={reload} />
      </div>
    );
  }
  if (!me || me.area !== area) {
    return (
      <div className="mx-auto max-w-md p-6">
        <LoadingBlock />
      </div>
    );
  }

  const items = nav.filter((item) => item.roles.includes(me.role) && (item.when?.(me) ?? true));
  const logout = async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => undefined);
    router.replace(loginPath);
  };
  const account = (
    <div className="flex items-center gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground">
        {initials(me.name)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{me.name}</p>
        <p className="truncate text-xs text-muted-foreground">{ROLE_LABELS[me.role]}</p>
      </div>
      <Button variant="ghost" size="icon-lg" aria-label="Log out" onClick={logout}>
        <LogOut className="size-4.5" aria-hidden />
      </Button>
    </div>
  );

  return (
    <MeContext.Provider value={me}>
      <ReloadMeContext.Provider value={reload}>
        <div className="flex min-h-dvh">
          <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-6 border-r bg-sidebar p-4 lg:flex">
            <div className="flex items-center justify-between">
              <Brand href={`/${area}`} />
              <ThemeToggle />
            </div>
            <div>
              <p className="px-3 pb-2 text-xs font-medium text-muted-foreground">
                {me.firm?.name ?? title}
              </p>
              <NavLinks items={items} />
            </div>
            <div className="mt-auto border-t pt-4">{account}</div>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col">
            <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b bg-background/95 px-4 backdrop-blur lg:hidden">
              <Brand href={`/${area}`} />
              <div className="flex items-center">
                <ThemeToggle />
                <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
                  <SheetTrigger
                    render={<Button variant="ghost" size="icon-lg" aria-label="Open menu" />}
                  >
                    <Menu className="size-5" aria-hidden />
                  </SheetTrigger>
                  <SheetContent side="right" className="w-72 gap-6 p-4">
                    <SheetHeader className="p-0">
                      <SheetTitle>{me.firm?.name ?? title}</SheetTitle>
                    </SheetHeader>
                    <NavLinks items={items} onNavigate={() => setMenuOpen(false)} />
                    <div className="mt-auto border-t pt-4">{account}</div>
                  </SheetContent>
                </Sheet>
              </div>
            </header>
            <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 lg:py-10">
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
            <footer className="border-t px-4 py-4 sm:px-6">
              <SafetyNote className="mx-auto max-w-5xl text-xs" />
            </footer>
          </div>
        </div>
      </ReloadMeContext.Provider>
    </MeContext.Provider>
  );
}

export function PageHeader({
  title,
  children,
  action,
}: {
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {children ? <p className="mt-1 text-sm text-muted-foreground">{children}</p> : null}
      </div>
      {action}
    </div>
  );
}
