"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import type { InvitePreviewDto } from "@gal/shared";
import { api, asApiError } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { AuthHeading } from "@/components/auth-layout";
import { FormError, TextField } from "@/components/form";
import {
  type LawyerChoices,
  LawyerDetailsFields,
  tooBig,
  withChoices,
} from "@/components/lawyer-details";
import { LoadingBlock } from "@/components/states";
import { Button } from "@/components/ui/button";

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const invite = useApi<InvitePreviewDto>(`/invites/${token}`);
  const [choices, setChoices] = useState<LawyerChoices>({
    areaIds: [],
    languages: ["English"],
    iaaCategories: [],
  });
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  if (invite.error) {
    return (
      <>
        <AuthHeading title="This invite cannot be used">{invite.error.message}</AuthHeading>
        <Link
          href="/portal/login"
          className="text-sm text-primary underline-offset-4 hover:underline"
        >
          Go to log in
        </Link>
      </>
    );
  }
  if (!invite.data) return <LoadingBlock />;
  const isLawyer = invite.data.role === "lawyer";

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    form.set("acceptTerms", form.get("acceptTerms") === "on" ? "true" : "false");
    const big = tooBig(form);
    if (big) return setError(big);
    setBusy(true);
    setError(undefined);
    setFields({});
    try {
      await api(`/invites/${token}`, {
        method: "POST",
        body: isLawyer ? withChoices(form, choices) : form,
      });
      router.replace("/portal");
    } catch (e) {
      const err = asApiError(e);
      setFields(err.fields);
      setError(Object.keys(err.fields).length ? "Some fields need fixing." : err.message);
      setBusy(false);
    }
  }

  return (
    <>
      <AuthHeading title={`Join ${invite.data.firmName}`}>
        Hello {invite.data.name}. You will log in with {invite.data.email}.
      </AuthHeading>
      <form onSubmit={submit} className="grid gap-4" noValidate>
        <TextField
          label="Choose a password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          hint="At least 10 characters."
          error={fields.password}
        />
        {isLawyer ? (
          <LawyerDetailsFields
            choices={choices}
            onChoices={setChoices}
            filesRequired
            errors={fields}
          />
        ) : null}
        <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2 text-sm">
          <input
            type="checkbox"
            name="acceptTerms"
            className="mt-0.5 size-5 shrink-0 accent-primary"
          />
          <span>
            I accept the terms of use and the privacy policy.
            {fields.acceptTerms ? (
              <span className="mt-1 block text-destructive">{fields.acceptTerms}</span>
            ) : null}
          </span>
        </label>
        <FormError message={error} />
        <Button type="submit" size="touch" disabled={busy}>
          {busy ? "Setting up…" : "Join the firm"}
        </Button>
      </form>
    </>
  );
}
