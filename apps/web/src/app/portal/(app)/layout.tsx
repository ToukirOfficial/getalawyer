"use client";

import { LayoutDashboard, Settings, Users } from "lucide-react";
import { FIRM_MANAGERS, FIRM_ROLES } from "@gal/shared";
import { AppShell, type NavItem } from "@/components/app-shell";

const NAV: NavItem[] = [
  { href: "/portal", label: "Dashboard", icon: LayoutDashboard, roles: FIRM_ROLES },
  { href: "/portal/team", label: "Team", icon: Users, roles: FIRM_MANAGERS },
  { href: "/portal/settings", label: "Settings", icon: Settings, roles: FIRM_ROLES },
];

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell area="portal" title="Firm portal" nav={NAV}>
      {children}
    </AppShell>
  );
}
