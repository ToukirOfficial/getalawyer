"use client";

import { LayoutDashboard, Mail, ScrollText } from "lucide-react";
import { PLATFORM_ROLES } from "@gal/shared";
import { AppShell, type NavItem } from "@/components/app-shell";

const NAV: NavItem[] = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard, roles: PLATFORM_ROLES },
  { href: "/admin/messages", label: "Email and SMS log", icon: Mail, roles: PLATFORM_ROLES },
  { href: "/admin/audit", label: "Audit log", icon: ScrollText, roles: PLATFORM_ROLES },
];

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell area="admin" title="Admin panel" nav={NAV}>
      {children}
    </AppShell>
  );
}
