"use client";

import {
  Building2,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  Mail,
  Scale,
  ScrollText,
  SlidersHorizontal,
  Tags,
} from "lucide-react";
import { PLATFORM_ROLES } from "@gal/shared";
import { AppShell, type NavItem } from "@/components/app-shell";

const NAV: NavItem[] = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard, roles: PLATFORM_ROLES },
  {
    href: "/admin/verification",
    label: "Verification",
    icon: ClipboardCheck,
    roles: PLATFORM_ROLES,
  },
  { href: "/admin/firms", label: "Firms", icon: Building2, roles: PLATFORM_ROLES },
  { href: "/admin/lawyers", label: "Lawyers", icon: Scale, roles: PLATFORM_ROLES },
  { href: "/admin/areas", label: "Areas of law", icon: Tags, roles: PLATFORM_ROLES },
  { href: "/admin/legal", label: "Legal documents", icon: FileText, roles: PLATFORM_ROLES },
  { href: "/admin/settings", label: "Settings", icon: SlidersHorizontal, roles: PLATFORM_ROLES },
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
