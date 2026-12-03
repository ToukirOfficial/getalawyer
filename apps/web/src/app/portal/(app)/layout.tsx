"use client";

import {
  BadgePoundSterling,
  Briefcase,
  Building2,
  CalendarClock,
  ClipboardCheck,
  CreditCard,
  FileText,
  Landmark,
  LayoutDashboard,
  Settings,
  Users,
} from "lucide-react";
import { FIRM_MANAGERS, FIRM_ROLES } from "@gal/shared";
import { AppShell, type NavItem } from "@/components/app-shell";

const NAV: NavItem[] = [
  { href: "/portal", label: "Dashboard", icon: LayoutDashboard, roles: FIRM_ROLES },
  {
    href: "/portal/onboarding",
    label: "Set-up",
    icon: ClipboardCheck,
    roles: FIRM_MANAGERS,
    when: (me) => me.firm?.status === "draft" || me.firm?.status === "rejected",
  },
  {
    href: "/portal/waiting",
    label: "Firm review",
    icon: ClipboardCheck,
    roles: FIRM_MANAGERS,
    when: (me) => me.firm?.status === "pending" || me.firm?.status === "suspended",
  },
  { href: "/portal/firm", label: "Firm profile", icon: Building2, roles: FIRM_MANAGERS },
  { href: "/portal/services", label: "Services", icon: Briefcase, roles: FIRM_MANAGERS },
  {
    href: "/portal/talk-now-prices",
    label: "Prices and rules",
    icon: BadgePoundSterling,
    roles: FIRM_MANAGERS,
  },
  { href: "/portal/availability", label: "Availability", icon: CalendarClock, roles: FIRM_ROLES },
  { href: "/portal/team", label: "Team", icon: Users, roles: FIRM_MANAGERS },
  { href: "/portal/documents", label: "Documents", icon: FileText, roles: FIRM_ROLES },
  { href: "/portal/payouts", label: "Payouts", icon: Landmark, roles: ["owner"] },
  { href: "/portal/billing", label: "Billing", icon: CreditCard, roles: ["owner"] },
  { href: "/portal/settings", label: "Settings", icon: Settings, roles: FIRM_ROLES },
];

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell area="portal" title="Firm portal" nav={NAV}>
      {children}
    </AppShell>
  );
}
