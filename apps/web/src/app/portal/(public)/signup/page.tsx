"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type AccountType,
  FIRM_REGULATORS,
  IAA_CATEGORIES,
  IAA_CATEGORY_LABELS,
  IAA_LEVELS,
  INDIVIDUAL_REGULATORS,
  REGULATOR_LABELS,
  type Regulator,
} from "@gal/shared";
import { api, asApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { AuthHeading } from "@/components/auth-layout";
import {
  CheckGroup,
  FormError,
  Honeypot,
  SelectField,
  TextField,
  TickField,
} from "@/components/form";
import { Turnstile } from "@/components/turnstile";
import { Button } from "@/components/ui/button";

const NUMBER_LABEL: Record<Regulator, string> = {
  sra: "SRA number",
  bsb: "BSB number",
  cilex: "CILEx membership number",
  iaa: "IAA registration number",
};

const ACCOUNT_CHOICES: { value: AccountType; title: string; text: string }[] = [
  { value: "firm", title: "I'm a firm", text: "A law firm or an IAA-registered adviser." },
  {
    value: "individual",
    title: "I'm an individual lawyer",
    text: "A freelance solicitor, a barrister or a CILEx lawyer working alone.",
  },
];

export default function SignupPage() {
  const router = useRouter();
  const [accountType, setAccountType] = useState<AccountType>("firm");
  const [regulator, setRegulator] = useState<Regulator>("sra");
  const [iaaCategories, setIaaCategories] = useState<string[]>([]);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string>();
  const onToken = useCallback((token: string) => setTurnstileToken(token), []);
  const firm = accountType === "firm";
  const regulators: readonly Regulator[] = firm ? FIRM_REGULATORS : INDIVIDUAL_REGULATORS;

  function pickAccount(next: AccountType) {
    setAccountType(next);
    setFields({});
    const allowed: readonly Regulator[] = next === "firm" ? FIRM_REGULATORS : INDIVIDUAL_REGULATORS;
    if (!allowed.includes(regulator)) setRegulator("sra");
  }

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
          accountType,
          regulator,
          regulatorNumber: form.get("regulatorNumber"),
          firmName: firm ? form.get("firmName") : undefined,
          ownerName: form.get("ownerName"),
          email: form.get("email"),
          phone: form.get("phone"),
          password: form.get("password"),
          iaaLevel: regulator === "iaa" ? Number(form.get("iaaLevel")) || undefined : undefined,
          iaaCategories: regulator === "iaa" ? iaaCategories : undefined,
          publicAccess: regulator === "bsb" ? form.get("publicAccess") === "on" : undefined,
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
      <AuthHeading title="Join Get a Lawyer">
        Nothing to pay up front. You pay a fee only when we bring you a new client.
      </AuthHeading>
      <form onSubmit={submit} className="relative grid gap-4" noValidate>
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">Who is joining?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {ACCOUNT_CHOICES.map((choice) => (
              <label
                key={choice.value}
                className={cn(
                  "flex min-h-11 cursor-pointer flex-col gap-0.5 rounded-lg border p-3 text-sm transition-colors has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
                  accountType === choice.value
                    ? "border-primary bg-secondary text-secondary-foreground"
                    : "bg-card hover:bg-muted",
                )}
              >
                <input
                  type="radio"
                  name="accountType"
                  value={choice.value}
                  checked={accountType === choice.value}
                  onChange={() => pickAccount(choice.value)}
                  className="sr-only"
                />
                <span className="font-medium">{choice.title}</span>
                <span className="text-muted-foreground">{choice.text}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <SelectField
          label="Regulator"
          name="regulator"
          value={regulator}
          onChange={(e) => {
            setRegulator(e.target.value as Regulator);
            setFields({});
          }}
          hint={
            firm
              ? "Barristers join as individual lawyers."
              : "IAA advisers join as a firm, even a sole adviser, because the IAA registers organisations."
          }
          error={fields.regulator}
        >
          {regulators.map((r) => (
            <option key={r} value={r}>
              {REGULATOR_LABELS[r]}
            </option>
          ))}
        </SelectField>
        {firm ? (
          <TextField
            label="Firm name"
            name="firmName"
            autoComplete="organization"
            required
            error={fields.firmName}
          />
        ) : null}
        <TextField
          label={NUMBER_LABEL[regulator]}
          name="regulatorNumber"
          inputMode={regulator === "sra" ? "numeric" : "text"}
          required
          hint={
            regulator === "sra"
              ? firm
                ? "We check it against the SRA register straight away."
                : "Your own SRA number. We check you are a freelance solicitor on the SRA register."
              : "Our team checks it against the register before you go live."
          }
          error={fields.regulatorNumber}
        />
        {regulator === "iaa" ? (
          <>
            <SelectField
              label="The firm's IAA level"
              name="iaaLevel"
              defaultValue=""
              required
              error={fields.iaaLevel}
            >
              <option value="" disabled>
                Pick a level
              </option>
              {IAA_LEVELS.map((l) => (
                <option key={l} value={l}>
                  Level {l}
                </option>
              ))}
            </SelectField>
            <CheckGroup
              legend="The firm's IAA categories"
              options={IAA_CATEGORIES.map((c) => ({ value: c, label: IAA_CATEGORY_LABELS[c] }))}
              value={iaaCategories}
              onChange={setIaaCategories}
              error={fields.iaaCategories}
            />
          </>
        ) : null}
        {regulator === "bsb" ? (
          <TickField name="publicAccess" error={fields.publicAccess}>
            I am a Public Access barrister, so clients can come to me directly.
          </TickField>
        ) : null}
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
        <TickField name="acceptTerms" error={fields.acceptTerms}>
          {firm
            ? "I accept the firm terms and the privacy policy on behalf of the firm."
            : "I accept the terms for lawyers and the privacy policy."}
        </TickField>
        <Turnstile onToken={onToken} />
        <FormError message={error} />
        <Button type="submit" size="touch" disabled={busy}>
          {busy
            ? regulator === "sra"
              ? "Checking the SRA register…"
              : "Creating your account…"
            : firm
              ? "Create firm account"
              : "Create my account"}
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
