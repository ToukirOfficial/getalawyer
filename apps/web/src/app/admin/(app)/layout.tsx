"use client";

import {
  BookOpen,
  Building2,
  CalendarCheck,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  LifeBuoy,
  Mail,
  Scale,
  ScrollText,
  SlidersHorizontal,
  ReceiptText,
  Tags,
  UserCheck,
  UserX,
} from "lucide-react";
import { PLATFORM_ROLES } from "@gal/shared";
import { AppShell, type NavItem } from "@/components/app-shell";

const NAV: NavItem[] = [
  {
    href: "/admin",
    group: "Overview",
    label: "Dashboard",
    icon: LayoutDashboard,
    roles: PLATFORM_ROLES,
  },
  {
    href: "/admin/verification",
    group: "Checks",
    label: "Verification",
    icon: ClipboardCheck,
    roles: PLATFORM_ROLES,
  },
  { href: "/admin/firms", group: "Checks", label: "Firms", icon: Building2, roles: PLATFORM_ROLES },
  { href: "/admin/lawyers", group: "Checks", label: "Lawyers", icon: Scale, roles: PLATFORM_ROLES },
  {
    href: "/admin/bookings",
    group: "Support",
    label: "Bookings",
    icon: CalendarCheck,
    roles: PLATFORM_ROLES,
  },
  {
    href: "/admin/disputes",
    group: "Support",
    label: "Disputes",
    icon: LifeBuoy,
    roles: PLATFORM_ROLES,
  },
  {
    href: "/admin/playbook",
    group: "Support",
    label: "Playbook",
    icon: BookOpen,
    roles: PLATFORM_ROLES,
  },
  {
    href: "/admin/appeals",
    group: "Money",
    label: "Fee appeals",
    icon: UserCheck,
    roles: PLATFORM_ROLES,
  },
  {
    href: "/admin/invoices",
    group: "Money",
    label: "Invoices",
    icon: ReceiptText,
    roles: PLATFORM_ROLES,
  },
  {
    href: "/admin/areas",
    group: "Content",
    label: "Areas of law",
    icon: Tags,
    roles: PLATFORM_ROLES,
  },
  {
    href: "/admin/legal",
    group: "Content",
    label: "Legal documents",
    icon: FileText,
    roles: PLATFORM_ROLES,
  },
  {
    href: "/admin/settings",
    group: "Platform",
    label: "Settings",
    icon: SlidersHorizontal,
    roles: PLATFORM_ROLES,
  },
  {
    href: "/admin/data-requests",
    group: "Records",
    label: "Data requests",
    icon: UserX,
    roles: ["platform_admin"],
  },
  {
    href: "/admin/messages",
    group: "Records",
    label: "Email and SMS log",
    icon: Mail,
    roles: PLATFORM_ROLES,
  },
  {
    href: "/admin/audit",
    group: "Records",
    label: "Audit log",
    icon: ScrollText,
    roles: PLATFORM_ROLES,
  },
];

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell area="admin" title="Admin panel" nav={NAV}>
      {children}
    </AppShell>
  );
}
