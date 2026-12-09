"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { LoginResponse } from "@gal/shared";
import { api, asApiError } from "@/lib/api";
import { AuthHeading } from "./auth-layout";
import { FormError, TextField } from "./form";
import { Button } from "./ui/button";

/** One login for everyone; afterwards each person lands in their own app. */
export function LoginForm({ area }: { area: "portal" | "admin" }) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      const res = await api<LoginResponse>("/auth/login", {
        method: "POST",
        json: { email: form.get("email"), password: form.get("password") },
      });
      router.replace(`/${res.area}`);
    } catch (e) {
      setError(asApiError(e).message);
      setBusy(false);
    }
  }

  return (
    <>
      <AuthHeading title={area === "admin" ? "Admin log in" : "Log in"}>
        {area === "admin" ? "For the Get A Lawyer team." : "For law firms and their lawyers."}
      </AuthHeading>
      <form onSubmit={submit} className="grid gap-4" noValidate>
        <TextField label="Email" name="email" type="email" autoComplete="username" required />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
        <FormError message={error} />
        <Button type="submit" size="touch" disabled={busy}>
          {busy ? "Logging in…" : "Log in"}
        </Button>
      </form>
      <div className="mt-6 grid gap-2 text-sm">
        <Link
          href="/portal/forgot"
          className="inline-flex min-h-11 w-fit items-center text-primary underline-offset-4 hover:underline"
        >
          Forgot your password?
        </Link>
        {area === "portal" ? (
          <p className="text-muted-foreground">
            New firm?{" "}
            <Link href="/portal/signup" className="text-primary underline-offset-4 hover:underline">
              Join Get A Lawyer
            </Link>
          </p>
        ) : null}
      </div>
    </>
  );
}
