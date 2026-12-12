"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { api, asApiError } from "@/lib/api";
import { AuthHeading } from "@/components/auth-layout";
import { FormError, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";

export default function ResetPage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [fieldError, setFieldError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(undefined);
    setFieldError(undefined);
    try {
      await api("/auth/reset", { method: "POST", json: { token, password: form.get("password") } });
      toast.success("Password changed. Log in with the new one.");
      router.replace("/portal/login");
    } catch (e) {
      const err = asApiError(e);
      setFieldError(err.fields.password);
      setError(err.fields.password ? undefined : err.message);
      setBusy(false);
    }
  }

  return (
    <>
      <AuthHeading title="Choose a new password">
        This also logs you out everywhere else.
      </AuthHeading>
      <form onSubmit={submit} className="grid gap-4" noValidate>
        <TextField
          label="New password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          hint="At least 10 characters."
          error={fieldError}
        />
        <FormError message={error} />
        <Button type="submit" size="touch" disabled={busy}>
          {busy ? "Saving…" : "Save password"}
        </Button>
      </form>
      <Link
        href="/portal/forgot"
        className="mt-6 inline-flex min-h-11 items-center text-sm text-primary underline-offset-4 hover:underline"
      >
        Send me a new link
      </Link>
    </>
  );
}
