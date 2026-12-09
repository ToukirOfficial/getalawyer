"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { MailCheck } from "lucide-react";
import { api, asApiError } from "@/lib/api";
import { AuthHeading } from "@/components/auth-layout";
import { FormError, Honeypot, TextField } from "@/components/form";
import { Turnstile } from "@/components/turnstile";
import { Button } from "@/components/ui/button";

export default function ForgotPage() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string>();
  const [fieldError, setFieldError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string>();
  const onToken = useCallback((token: string) => setTurnstileToken(token), []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(undefined);
    setFieldError(undefined);
    try {
      await api("/auth/forgot", {
        method: "POST",
        json: {
          email: form.get("email"),
          website: form.get("website") || undefined,
          turnstileToken,
        },
      });
      setSent(true);
    } catch (e) {
      const err = asApiError(e);
      setFieldError(err.fields.email);
      setError(err.fields.email ? undefined : err.message);
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div className="text-center">
        <span className="mx-auto grid size-12 place-items-center rounded-full bg-ok-soft text-ok">
          <MailCheck className="size-6" aria-hidden />
        </span>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">Check your email</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          If that email has an account, a link to choose a new password is on its way. It works for
          60 minutes.
        </p>
        <Link
          href="/portal/login"
          className="mt-6 inline-flex min-h-11 items-center text-sm text-primary underline-offset-4 hover:underline"
        >
          Back to log in
        </Link>
      </div>
    );
  }

  return (
    <>
      <AuthHeading title="Forgot your password?">
        Enter your email and we will send a link to choose a new one.
      </AuthHeading>
      <form onSubmit={submit} className="relative grid gap-4" noValidate>
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="username"
          required
          error={fieldError}
        />
        <Honeypot />
        <Turnstile onToken={onToken} />
        <FormError message={error} />
        <Button type="submit" size="touch" disabled={busy}>
          {busy ? "Sending…" : "Send the link"}
        </Button>
      </form>
      <Link
        href="/portal/login"
        className="mt-6 inline-flex min-h-11 items-center text-sm text-primary underline-offset-4 hover:underline"
      >
        Back to log in
      </Link>
    </>
  );
}
