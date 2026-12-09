"use client";

import { useState } from "react";
import { toast } from "sonner";
import {
  type AreaDto,
  type IaaCategory,
  type LawyerStatus,
  IAA_CATEGORIES,
  IAA_CATEGORY_LABELS,
  IAA_LEVELS,
  LANGUAGES,
  MAX_UPLOAD_MB,
  REGULATOR_LABELS,
  REGULATORS,
  type Regulator,
} from "@gal/shared";
import { api, asApiError } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { CheckGroup, FormError, SelectField, TextField, TickField } from "./form";
import { Button } from "./ui/button";
import { ErrorState, LoadingBlock } from "./states";

export interface LawyerChoices {
  areaIds: string[];
  languages: string[];
  iaaCategories?: string[];
}

export interface LawyerDefaults {
  regulator?: string;
  regulatorNumber?: string;
  iaaLevel?: number | null;
  publicAccess?: boolean;
  certificateExpiry?: string | null;
}

/** Returns a message if a chosen file is too big to send, before the upload starts. */
export function tooBig(form: FormData): string | undefined {
  for (const name of ["photo", "certificate"]) {
    const file = form.get(name);
    if (file instanceof File && file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      return `${file.name} is over ${MAX_UPLOAD_MB} MB. Choose a smaller file.`;
    }
  }
  return undefined;
}

/** Adds the tick-box choices to the form and drops empty file inputs and unused fields. */
export function withChoices(form: FormData, choices: LawyerChoices): FormData {
  form.set("areaIds", JSON.stringify(choices.areaIds));
  form.set("languages", JSON.stringify(choices.languages));
  if (form.get("regulator") === "iaa") {
    form.set("iaaCategories", JSON.stringify(choices.iaaCategories ?? []));
  } else {
    form.delete("iaaLevel");
  }
  for (const name of ["photo", "certificate"]) {
    const file = form.get(name);
    if (file instanceof File && file.size === 0) form.delete(name);
  }
  return form;
}

/**
 * The fields a lawyer fills in: regulator, number, areas, languages, photo and practising
 * certificate, plus the IAA level and categories or the Public Access tick where they apply.
 * Used when accepting an invite and under Settings. An individual account's regulator and
 * number are fixed at sign-up, so `lockedRegulator` hides the choice.
 */
export function LawyerDetailsFields({
  choices,
  onChoices,
  defaults = {},
  filesRequired,
  errors = {},
  lockedRegulator,
}: {
  choices: LawyerChoices;
  onChoices: (next: LawyerChoices) => void;
  defaults?: LawyerDefaults;
  filesRequired: boolean;
  errors?: Record<string, string>;
  lockedRegulator?: Regulator;
}) {
  const areas = useApi<AreaDto[]>("/public/areas");
  const [regulator, setRegulator] = useState<Regulator>(
    lockedRegulator ?? (defaults.regulator as Regulator | undefined) ?? "sra",
  );
  if (areas.error) return <ErrorState error={areas.error} onRetry={areas.reload} />;
  if (!areas.data) return <LoadingBlock rows={3} />;
  const fileHint = filesRequired ? "" : " Leave empty to keep the current one.";
  const iaa = regulator === "iaa";

  return (
    <>
      {lockedRegulator ? (
        <input type="hidden" name="regulator" value={lockedRegulator} />
      ) : (
        <SelectField
          label="Regulator"
          name="regulator"
          value={regulator}
          onChange={(e) => setRegulator(e.target.value as Regulator)}
          error={errors.regulator}
        >
          {REGULATORS.map((r) => (
            <option key={r} value={r}>
              {REGULATOR_LABELS[r]}
            </option>
          ))}
        </SelectField>
      )}
      <TextField
        label="Number on the register"
        name="regulatorNumber"
        defaultValue={defaults.regulatorNumber}
        readOnly={Boolean(lockedRegulator && defaults.regulatorNumber)}
        required
        hint={
          lockedRegulator
            ? "Your account is tied to this number."
            : "We check it against the regulator's register."
        }
        error={errors.regulatorNumber}
      />
      {iaa ? (
        <>
          <SelectField
            label="Your IAA level"
            name="iaaLevel"
            defaultValue={defaults.iaaLevel ? String(defaults.iaaLevel) : ""}
            required
            hint="You can only be offered for work at or below your level."
            error={errors.iaaLevel}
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
            legend="Your IAA categories"
            options={IAA_CATEGORIES.map((c) => ({ value: c, label: IAA_CATEGORY_LABELS[c] }))}
            value={choices.iaaCategories ?? []}
            onChange={(iaaCategories) => onChoices({ ...choices, iaaCategories })}
            error={errors.iaaCategories}
          />
        </>
      ) : null}
      {regulator === "bsb" ? (
        <TickField
          name="publicAccess"
          defaultChecked={defaults.publicAccess}
          error={errors.publicAccess}
        >
          I am a Public Access barrister, so clients can come to me directly.
        </TickField>
      ) : null}
      <CheckGroup
        legend="Areas of law"
        options={areas.data
          .filter((a) => !iaa || a.immigration)
          .map((a) => ({ value: a.id, label: a.name }))}
        value={choices.areaIds}
        onChange={(areaIds) => onChoices({ ...choices, areaIds })}
        error={errors.areaIds}
      />
      <CheckGroup
        legend="Languages you advise in"
        options={LANGUAGES.map((l) => ({ value: l, label: l }))}
        value={choices.languages}
        onChange={(languages) => onChoices({ ...choices, languages })}
        error={errors.languages}
      />
      <TextField
        label="Your photo"
        name="photo"
        type="file"
        accept="image/jpeg,image/png"
        required={filesRequired}
        hint={`JPG or PNG, up to ${MAX_UPLOAD_MB} MB. Clients see it on your profile.${fileHint}`}
        className="h-auto py-2"
      />
      <TextField
        label="Practising certificate"
        name="certificate"
        type="file"
        accept="application/pdf,image/jpeg,image/png"
        required={filesRequired}
        hint={`PDF, JPG or PNG, up to ${MAX_UPLOAD_MB} MB. Only your firm and our team can open it.${fileHint}`}
        className="h-auto py-2"
      />
      <TextField
        label="Certificate expiry date"
        name="certificateExpiry"
        type="date"
        defaultValue={defaults.certificateExpiry ?? undefined}
        required
        error={errors.certificateExpiry}
      />
    </>
  );
}

/** What GET /portal/me/lawyer returns. */
export interface MyLawyer {
  id: string;
  status: LawyerStatus;
  regulator: Regulator;
  regulatorNumber: string;
  iaaLevel: number | null;
  iaaCategories: IaaCategory[];
  publicAccess: boolean;
  languages: string[];
  areaIds: string[];
  photoFileId: string | null;
  certificateExpiry: string | null;
}

/** Add or change your own lawyer details. Under Settings, and step 1 for individual accounts. */
export function LawyerForm({
  current,
  onSaved,
  lockedRegulator,
  saveLabel,
}: {
  current: MyLawyer | null;
  onSaved: () => void;
  lockedRegulator?: Regulator;
  saveLabel?: string;
}) {
  const [choices, setChoices] = useState<LawyerChoices>({
    areaIds: current?.areaIds ?? [],
    languages: current?.languages ?? ["English"],
    iaaCategories: current?.iaaCategories ?? [],
  });
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const big = tooBig(form);
    if (big) return setError(big);
    setBusy(true);
    setError(undefined);
    setFields({});
    try {
      await api("/portal/me/lawyer", { method: "PUT", body: withChoices(form, choices) });
      toast.success("Saved.");
      onSaved();
    } catch (e) {
      const err = asApiError(e);
      setFields(err.fields);
      setError(Object.keys(err.fields).length ? "Some fields need fixing." : err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid max-w-xl gap-4" noValidate>
      <LawyerDetailsFields
        choices={choices}
        onChoices={setChoices}
        defaults={current ?? {}}
        filesRequired={!current?.photoFileId || !current.certificateExpiry}
        errors={fields}
        lockedRegulator={lockedRegulator}
      />
      <FormError message={error} />
      <Button type="submit" size="touch" className="w-fit" disabled={busy}>
        {busy ? "Saving…" : (saveLabel ?? (current ? "Save changes" : "Add my lawyer details"))}
      </Button>
    </form>
  );
}
