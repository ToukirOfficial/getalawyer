"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, Lock, Mail, ShieldCheck } from "lucide-react";
import type { LoginResponse } from "@gal/shared";
import { api, asApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { AuthHeading } from "./auth-layout";
import { FormError } from "./form";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

/** What the photo panel says for each kind of login. */
const ASIDE = {
  admin: {
    chip: "Admin panel",
    title: "Every lawyer checked",
    accent: "before anyone sees them",
    points: [
      "Register, contact and identity checks",
      "Insurance and certificates kept in date",
      "Disputes answered within 24 hours",
    ],
  },
  portal: {
    chip: "For law firms and lawyers",
    title: "Clients who are",
    accent: "ready to talk",
    points: [
      "Fixed-price services, shown first",
      "Talk-now video calls in the browser",
      "You pay only when a new client books",
    ],
  },
} as const;

/** An input with an icon on the left, for the two login fields. */
function IconField({
  label,
  icon: Icon,
  trailing,
  aside,
  ...input
}: {
  label: string;
  icon: typeof Mail;
  trailing?: React.ReactNode;
  aside?: React.ReactNode;
} & React.ComponentProps<"input">) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={id}>{label}</Label>
        {aside}
      </div>
      <div className="relative">
        <Icon
          className="pointer-events-none absolute top-1/2 left-4 size-4.5 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          id={id}
          className={cn("h-12 rounded-full pl-11 text-base md:text-base", trailing && "pr-12")}
          {...input}
        />
        {trailing}
      </div>
    </div>
  );
}

/** One login for everyone; afterwards each person lands in their own app. */
export function LoginForm({ area }: { area: "portal" | "admin" }) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const aside = ASIDE[area];

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      const res = await api<LoginResponse>("/auth/login", {
        method: "POST",
        json: { email: String(form.get("email")).trim(), password: form.get("password") },
      });
      router.replace(`/${res.area}`);
    } catch (e) {
      setError(asApiError(e).message);
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4 lg:min-h-[38rem] lg:grid-cols-[1fr_1.05fr]">
      {/* The form. */}
      <div className="card-premium flex flex-col justify-center p-6 sm:p-10 lg:p-14">
        <p className="chip mb-6 h-8 w-fit px-3.5 text-[0.8125rem]">
          <ShieldCheck className="size-4 text-ok" aria-hidden />
          {area === "admin" ? "Get A Lawyer team only" : "Firm and lawyer login"}
        </p>
        <AuthHeading title="Welcome" accent="back">
          {area === "admin"
            ? "Log in to check firms, help clients and run the platform."
            : "Log in to take calls, manage bookings and run your listing."}
        </AuthHeading>

        <form onSubmit={submit} className="grid gap-5" noValidate>
          <IconField
            label="Email"
            icon={Mail}
            name="email"
            type="email"
            autoComplete="username"
            placeholder="you@example.com"
            required
            autoFocus
          />
          <IconField
            label="Password"
            icon={Lock}
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            aside={
              <Link
                href="/portal/forgot"
                className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                Forgot your password?
              </Link>
            }
            trailing={
              <button
                type="button"
                onClick={() => setShowPassword((shown) => !shown)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                className="absolute top-1/2 right-1.5 grid size-10 -translate-y-1/2 place-items-center rounded-full text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {showPassword ? (
                  <EyeOff className="size-4.5" aria-hidden />
                ) : (
                  <Eye className="size-4.5" aria-hidden />
                )}
              </button>
            }
          />
          <FormError message={error} />
          <Button type="submit" size="xl" className="mt-1 w-full" disabled={busy}>
            {busy ? "Logging in…" : "Log in"}
            {busy ? null : <ArrowRight className="size-4.5" aria-hidden />}
          </Button>
        </form>

        {area === "portal" ? (
          <p className="mt-8 text-[0.9375rem] text-muted-foreground">
            New firm or lawyer?{" "}
            <Link
              href="/portal/signup"
              className="font-medium text-foreground underline underline-offset-4"
            >
              Join Get A Lawyer
            </Link>
          </p>
        ) : (
          <p className="mt-8 text-[0.9375rem] text-muted-foreground">
            A firm or lawyer?{" "}
            <Link
              href="/portal/login"
              className="font-medium text-foreground underline underline-offset-4"
            >
              Log in to the firm portal
            </Link>
          </p>
        )}
      </div>

      {/* The photo panel: what the product is for, on large screens. */}
      <div className="relative hidden overflow-hidden rounded-[1.75rem] bg-[oklch(0.16_0_0)] text-white shadow-premium lg:block">
        {/* eslint-disable-next-line @next/next/no-img-element -- local stock photo */}
        <img
          src="/images/hero-call.jpg"
          alt=""
          className="absolute inset-0 size-full object-cover object-[60%_center]"
        />
        <div
          aria-hidden
          className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-black/10"
        />
        <p className="glass-dark absolute top-6 left-6 inline-flex h-9 items-center gap-2 rounded-full px-3.5 text-sm font-medium">
          <span className="live-dot" aria-hidden />
          {aside.chip}
        </p>
        <div className="absolute inset-x-6 bottom-6 grid gap-5">
          <h2 className="heading text-[2.5rem] leading-[1.05] text-white">
            {aside.title} <span className="accent">{aside.accent}</span>
          </h2>
          <ul className="glass-dark grid gap-2.5 rounded-2xl p-5 text-[0.9375rem]">
            {aside.points.map((point) => (
              <li key={point} className="flex items-center gap-3">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-ok/90 text-[0.6875rem] text-white">
                  ✓
                </span>
                {point}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
