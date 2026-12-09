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
  RefreshCw,
  Tags,
  UserCheck,
  UserX,
  Users,
  Video,
} from "lucide-react";
import { CHECKERS, type MeDto, PLATFORM_ROLES, STAFF_ROLES } from "@gal/shared";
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
    roles: STAFF_ROLES,
  },
  { href: "/admin/firms", group: "Checks", label: "Firms", icon: Building2, roles: STAFF_ROLES },
  { href: "/admin/lawyers", group: "Checks", label: "Lawyers", icon: Scale, roles: STAFF_ROLES },
  {
    href: "/admin/rechecks",
    group: "Checks",
    label: "Re-checks",
    icon: RefreshCw,
    roles: STAFF_ROLES,
  },
  {
    href: "/admin/availability",
    group: "Checks",
    label: "Video checks",
    icon: Video,
    roles: CHECKERS,
  },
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
    href: "/admin/staff",
    group: "Platform",
    label: "Staff",
    icon: Users,
    roles: ["platform_admin"],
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

/** A verifier works only on checks, after accepting the declaration (A-23, A-25). */
const VERIFIER_PAGES = [
  "/admin/verification",
  "/admin/firms",
  "/admin/lawyers",
  "/admin/rechecks",
  "/admin/availability",
  "/admin/video-checks",
];
function redirect(me: MeDto, pathname: string): string | null {
  if (me.staff?.declarationNeeded) {
    return pathname === "/admin/declaration" ? null : "/admin/declaration";
  }
  if (me.role !== "platform_verifier") {
    return pathname === "/admin/declaration" ? "/admin" : null;
  }
  const allowed = VERIFIER_PAGES.some(
    (page) => pathname === page || pathname.startsWith(`${page}/`),
  );
  return allowed ? null : "/admin/verification";
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell area="admin" title="Admin panel" nav={NAV} redirect={redirect}>
      {children}
    </AppShell>
  );
}
