"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, asApiError } from "@/lib/api";
import { AuthHeading } from "@/components/auth-layout";
import { FormError, Honeypot, TextField } from "@/components/form";
import { Turnstile } from "@/components/turnstile";
import { Button } from "@/components/ui/button";

export default function SignupPage() {
  const router = useRouter();
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string>();
  const onToken = useCallback((token: string) => setTurnstileToken(token), []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(undefined);
    setFields({});
    try {
      await api("/firms/signup", {
        method: "POST",
        json: {
          firmName: form.get("firmName"),
          sraNumber: form.get("sraNumber"),
          ownerName: form.get("ownerName"),
          email: form.get("email"),
          phone: form.get("phone"),
          password: form.get("password"),
          acceptTerms: form.get("acceptTerms") === "on",
          website: form.get("website") || undefined,
          turnstileToken,
        },
      });
      router.replace("/portal");
    } catch (e) {
      const err = asApiError(e);
      setFields(err.fields);
      setError(Object.keys(err.fields).length ? undefined : err.message);
      setBusy(false);
    }
  }

  return (
    <>
      <AuthHeading title="Join as a law firm">
        Nothing to pay up front. You pay a fee only when we bring you a new client.
      </AuthHeading>
      <form onSubmit={submit} className="relative grid gap-4" noValidate>
        <TextField
          label="Firm name"
          name="firmName"
          autoComplete="organization"
          required
          error={fields.firmName}
        />
        <TextField
          label="SRA number"
          name="sraNumber"
          inputMode="numeric"
          required
          hint="We check it against the SRA register straight away."
          error={fields.sraNumber}
        />
        <TextField
          label="Your name"
          name="ownerName"
          autoComplete="name"
          required
          error={fields.ownerName}
        />
        <TextField
          label="Work email"
          name="email"
          type="email"
          autoComplete="email"
          required
          error={fields.email}
        />
        <TextField
          label="Phone"
          name="phone"
          type="tel"
          autoComplete="tel"
          required
          error={fields.phone}
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          hint="At least 10 characters."
          error={fields.password}
        />
        <Honeypot />
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            name="acceptTerms"
            className="mt-0.5 size-5 shrink-0 accent-primary"
          />
          <span>
            I accept the firm terms and the privacy policy on behalf of the firm.
            {fields.acceptTerms ? (
              <span className="mt-1 block text-destructive">{fields.acceptTerms}</span>
            ) : null}
          </span>
        </label>
        <Turnstile onToken={onToken} />
        <FormError message={error} />
        <Button type="submit" size="touch" disabled={busy}>
          {busy ? "Checking the SRA register…" : "Create firm account"}
        </Button>
      </form>
      <p className="mt-6 text-sm text-muted-foreground">
        Already joined?{" "}
        <Link href="/portal/login" className="text-primary underline-offset-4 hover:underline">
          Log in
        </Link>
      </p>
    </>
  );
}
