"use client";

import { type AreaDto, LANGUAGES, MAX_UPLOAD_MB, REGULATOR_LABELS, REGULATORS } from "@gal/shared";
import { useApi } from "@/lib/use-api";
import { CheckGroup, TextField } from "./form";
import { ErrorState, LoadingBlock } from "./states";
import { Label } from "./ui/label";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";

export interface LawyerChoices {
  areaIds: string[];
  languages: string[];
}

export interface LawyerDefaults {
  regulator?: string;
  regulatorNumber?: string;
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

/** Adds the tick-box choices to the form and drops empty file inputs. */
export function withChoices(form: FormData, choices: LawyerChoices): FormData {
  form.set("areaIds", JSON.stringify(choices.areaIds));
  form.set("languages", JSON.stringify(choices.languages));
  for (const name of ["photo", "certificate"]) {
    const file = form.get(name);
    if (file instanceof File && file.size === 0) form.delete(name);
  }
  return form;
}

/**
 * The fields a lawyer fills in: regulator, number, areas, languages, photo and practising
 * certificate. Used when accepting an invite and under Settings.
 */
export function LawyerDetailsFields({
  choices,
  onChoices,
  defaults = {},
  filesRequired,
  errors = {},
}: {
  choices: LawyerChoices;
  onChoices: (next: LawyerChoices) => void;
  defaults?: LawyerDefaults;
  filesRequired: boolean;
  errors?: Record<string, string>;
}) {
  const areas = useApi<AreaDto[]>("/public/areas");
  if (areas.error) return <ErrorState error={areas.error} onRetry={areas.reload} />;
  if (!areas.data) return <LoadingBlock rows={3} />;
  const fileHint = filesRequired ? "" : " Leave empty to keep the current one.";

  return (
    <>
      <div className="grid gap-1.5">
        <Label htmlFor="regulator">Regulator</Label>
        <NativeSelect
          id="regulator"
          name="regulator"
          defaultValue={defaults.regulator ?? "sra"}
          className="w-full [&_select]:h-11 [&_select]:text-base"
        >
          {REGULATORS.map((r) => (
            <NativeSelectOption key={r} value={r}>
              {REGULATOR_LABELS[r]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      <TextField
        label="Number on the register"
        name="regulatorNumber"
        defaultValue={defaults.regulatorNumber}
        required
        hint="We check it against the regulator's register."
        error={errors.regulatorNumber}
      />
      <CheckGroup
        legend="Areas of law"
        options={areas.data.map((a) => ({ value: a.id, label: a.name }))}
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
