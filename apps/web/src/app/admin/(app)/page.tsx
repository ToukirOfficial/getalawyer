"use client";

import Link from "next/link";
import { ArrowRight, Building2, ClipboardCheck, Mail, Scale, ScrollText } from "lucide-react";
import { ROLE_LABELS } from "@gal/shared";
import { PageHeader, useMe } from "@/components/app-shell";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const LINKS = [
  {
    href: "/admin/verification",
    icon: ClipboardCheck,
    title: "Verification queue",
    text: "Firms, lawyers and documents waiting for a check.",
  },
  {
    href: "/admin/firms",
    icon: Building2,
    title: "Firms",
    text: "Search every firm, see its details, suspend or lift a suspension.",
  },
  {
    href: "/admin/lawyers",
    icon: Scale,
    title: "Lawyers",
    text: "Search lawyers across all firms.",
  },
  {
    href: "/admin/messages",
    icon: Mail,
    title: "Email and SMS log",
    text: "Every message the system has written, with its full text.",
  },
  {
    href: "/admin/audit",
    icon: ScrollText,
    title: "Audit log",
    text: "Who did what and when: approvals, suspensions, role changes.",
  },
];

export default function AdminHome() {
  const me = useMe();
  return (
    <>
      <PageHeader title="Admin panel">
        {me.name} · {ROLE_LABELS[me.role]}
      </PageHeader>
      <div className="grid gap-4 md:grid-cols-2">
        {LINKS.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="group rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <Card className="h-full transition-colors group-hover:border-primary/50">
              <CardHeader>
                <link.icon className="mb-2 size-5 text-primary" aria-hidden />
                <CardTitle className="flex items-center gap-2">
                  {link.title}
                  <ArrowRight
                    className="size-4 transition-transform group-hover:translate-x-0.5"
                    aria-hidden
                  />
                </CardTitle>
                <CardDescription>{link.text}</CardDescription>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
    </>
  );
}
