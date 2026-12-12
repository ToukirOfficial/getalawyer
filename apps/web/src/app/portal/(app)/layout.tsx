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
  CalendarDays,
  Link2,
  Sun,
  Users,
  Video,
} from "lucide-react";
import { FIRM_MANAGERS, FIRM_ROLES } from "@gal/shared";
import { AppShell, type NavItem } from "@/components/app-shell";
import { LawyerLive } from "@/components/lawyer-live";

const NAV: NavItem[] = [
  {
    href: "/portal",
    group: "Overview",
    label: "Dashboard",
    icon: LayoutDashboard,
    roles: FIRM_ROLES,
  },
  {
    href: "/portal/onboarding",
    group: "Overview",
    label: "Set-up",
    icon: ClipboardCheck,
    roles: FIRM_MANAGERS,
    when: (me) => me.firm?.status === "draft" || me.firm?.status === "rejected",
  },
  {
    href: "/portal/waiting",
    group: "Overview",
    label: "Firm review",
    icon: ClipboardCheck,
    roles: FIRM_MANAGERS,
    when: (me) => me.firm?.status === "pending" || me.firm?.status === "suspended",
  },
  {
    href: "/portal/video-check",
    group: "Overview",
    label: "Video check",
    icon: Video,
    roles: ["owner"],
    // PRD 5.10 check 4: only individual lawyers, until they are approved.
    when: (me) => me.firm?.accountType === "individual" && me.firm.status !== "approved",
  },
  { href: "/portal/my-day", group: "Bookings", label: "My day", icon: Sun, roles: FIRM_ROLES },
  {
    href: "/portal/bookings",
    group: "Bookings",
    label: "Bookings",
    icon: CalendarDays,
    roles: FIRM_ROLES,
  },
  {
    href: "/portal/firm",
    group: "Your firm",
    label: "Firm profile",
    icon: Building2,
    roles: FIRM_MANAGERS,
    individual: { group: "Your practice", label: "Public profile" },
  },
  {
    href: "/portal/services",
    group: "What you sell",
    label: "Services",
    icon: Briefcase,
    roles: FIRM_MANAGERS,
  },
  {
    href: "/portal/talk-now-prices",
    group: "What you sell",
    label: "Prices and rules",
    icon: BadgePoundSterling,
    roles: FIRM_MANAGERS,
  },
  {
    href: "/portal/availability",
    group: "What you sell",
    label: "Availability",
    icon: CalendarClock,
    roles: FIRM_ROLES,
  },
  {
    href: "/portal/booking-link",
    group: "What you sell",
    label: "Booking link",
    icon: Link2,
    roles: FIRM_MANAGERS,
  },
  {
    href: "/portal/team",
    group: "Your firm",
    label: "Team",
    icon: Users,
    roles: FIRM_MANAGERS,
    // P-39: an individual lawyer works alone.
    when: (me) => me.firm?.accountType !== "individual",
  },
  {
    href: "/portal/documents",
    group: "Your firm",
    label: "Documents",
    icon: FileText,
    roles: FIRM_ROLES,
    individual: { group: "Your practice" },
  },
  { href: "/portal/payouts", group: "Money", label: "Payouts", icon: Landmark, roles: ["owner"] },
  { href: "/portal/billing", group: "Money", label: "Billing", icon: CreditCard, roles: ["owner"] },
  {
    href: "/portal/settings",
    group: "Account",
    label: "Settings",
    icon: Settings,
    roles: FIRM_ROLES,
  },
];

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell area="portal" title="Firm portal" nav={NAV}>
      {children}
      <LawyerLive />
    </AppShell>
  );
}
