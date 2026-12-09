"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { type AreaDto, type FirmProfileDto, LANGUAGES, MAX_UPLOAD_MB } from "@gal/shared";
import { api } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { useFormAction } from "@/lib/use-form";
import { CheckGroup, FormError, TextAreaField, TextField, TickField } from "./form";
import { ErrorState, LoadingBlock } from "./states";
import { Button } from "./ui/button";

interface FormProps {
  firm: FirmProfileDto;
  /** Called with the saved profile. */
  onSaved: (firm: FirmProfileDto) => void;
  saveLabel?: string;
}

/** Logo, about, phone, website, VAT note and languages (PRD W1 step 3). */
export function FirmProfileForm({ firm, onSaved, saveLabel = "Save" }: FormProps) {
  const [languages, setLanguages] = useState<string[]>(
    firm.languages.length ? firm.languages : ["English"],
  );
  const form = useFormAction();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const logo = data.get("logo");
    if (logo instanceof File && logo.size === 0) data.delete("logo");
    if (logo instanceof File && logo.size > MAX_UPLOAD_MB * 1024 * 1024) {
      return form.setError(`The logo is over ${MAX_UPLOAD_MB} MB. Choose a smaller file.`);
    }
    data.set("languages", JSON.stringify(languages));
    let saved: FirmProfileDto | undefined;
    const ok = await form.run(async () => {
      saved = await api<FirmProfileDto>("/portal/firm/profile", { method: "PUT", body: data });
    });
    if (ok && saved) {
      toast.success("Profile saved.");
      onSaved(saved);
    }
  }

  return (
    <form onSubmit={submit} className="grid max-w-xl gap-4" noValidate>
      <div className="flex items-center gap-4">
        {firm.logoFileId ? (
          // eslint-disable-next-line @next/next/no-img-element -- served by the API, not a static asset
          <img
            src={`/api/public/files/${firm.logoFileId}`}
            alt={`${firm.name} logo`}
            className="size-16 shrink-0 rounded-xl border bg-card object-contain"
          />
        ) : null}
        <div className="min-w-0 flex-1">
          <TextField
            label="Logo"
            name="logo"
            type="file"
            accept="image/jpeg,image/png"
            hint={`JPG or PNG, up to ${MAX_UPLOAD_MB} MB. Optional.`}
            className="h-auto py-2"
          />
        </div>
      </div>
      <TextAreaField
        label="About the firm"
        name="about"
        defaultValue={firm.about ?? ""}
        required
        maxLength={2000}
        hint="Clients read this on your firm's page. Say who you help and how."
        error={form.fields.about}
      />
      <TextField
        label="Phone"
        name="phone"
        type="tel"
        autoComplete="tel"
        defaultValue={firm.phone}
        required
        error={form.fields.phone}
      />
      <TextField
        label="Website"
        name="website"
        type="url"
        inputMode="url"
        placeholder="https://"
        defaultValue={firm.website ?? ""}
        hint="Optional."
        error={form.fields.website}
      />
      <TextField
        label="VAT note"
        name="vatNote"
        defaultValue={firm.vatNote ?? ""}
        maxLength={200}
        hint='Optional. Shown next to your prices, for example "Prices include VAT".'
        error={form.fields.vatNote}
      />
      <CheckGroup
        legend="Languages the firm advises in"
        options={LANGUAGES.map((language) => ({ value: language, label: language }))}
        value={languages}
        onChange={setLanguages}
        error={form.fields.languages}
      />
      <FormError message={form.error} />
      <Button type="submit" size="touch" className="w-fit" disabled={form.busy}>
        {form.busy ? "Saving…" : saveLabel}
      </Button>
    </form>
  );
}

interface OfficeRow {
  key: number;
  id?: string;
  line1: string;
  line2: string;
  town: string;
  postcode: string;
}

let nextKey = 1;
const blankOffice = (): OfficeRow => ({
  key: nextKey++,
  line1: "",
  line2: "",
  town: "",
  postcode: "",
});

/** Offices and areas of law (PRD W1 step 3). */
export function OfficesAreasForm({ firm, onSaved, saveLabel = "Save" }: FormProps) {
  const areas = useApi<AreaDto[]>("/public/areas");
  const [offices, setOffices] = useState<OfficeRow[]>(() =>
    firm.offices.length
      ? firm.offices.map((office) => ({ ...office, key: nextKey++, line2: office.line2 ?? "" }))
      : [blankOffice()],
  );
  const [areaIds, setAreaIds] = useState<string[]>(firm.areaIds);
  const [remoteOnly, setRemoteOnly] = useState(firm.remoteOnly);
  const individual = firm.accountType === "individual";
  const form = useFormAction();

  const change = (key: number, patch: Partial<OfficeRow>) =>
    setOffices((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    let saved: FirmProfileDto | undefined;
    const ok = await form.run(async () => {
      saved = await api<FirmProfileDto>("/portal/firm/offices", {
        method: "PUT",
        json: {
          offices: offices.map((office) => ({
            id: office.id,
            line1: office.line1,
            line2: office.line2,
            town: office.town,
            postcode: office.postcode,
          })),
          areaIds,
          remoteOnly: individual && remoteOnly,
        },
      });
    });
    if (ok && saved) {
      toast.success(individual ? "Saved." : "Offices and areas saved.");
      onSaved(saved);
    }
  }

  if (areas.error) return <ErrorState error={areas.error} onRetry={areas.reload} />;
  if (!areas.data) return <LoadingBlock rows={3} />;

  return (
    <form onSubmit={submit} className="grid max-w-xl gap-6" noValidate>
      {individual ? (
        <TickField checked={remoteOnly} onChange={(e) => setRemoteOnly(e.target.checked)}>
          I work remotely and have no office. Clients meet me by video or phone.
        </TickField>
      ) : null}
      {individual && remoteOnly ? null : (
        <div className="grid gap-4">
          {form.fields.offices ? (
            <p className="text-sm text-destructive">{form.fields.offices}</p>
          ) : null}
          {offices.map((office, index) => (
            <fieldset key={office.key} className="grid gap-3 rounded-xl border bg-card p-4">
              <legend className="flex w-full items-center justify-between px-1 text-sm font-medium">
                Office {index + 1}
              </legend>
              <TextField
                label="Address line 1"
                autoComplete="address-line1"
                value={office.line1}
                onChange={(e) => change(office.key, { line1: e.target.value })}
                required
                error={form.fields[`offices.${index}.line1`]}
              />
              <TextField
                label="Address line 2"
                autoComplete="address-line2"
                value={office.line2}
                onChange={(e) => change(office.key, { line2: e.target.value })}
                hint="Optional."
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField
                  label="Town or city"
                  autoComplete="address-level2"
                  value={office.town}
                  onChange={(e) => change(office.key, { town: e.target.value })}
                  required
                  error={form.fields[`offices.${index}.town`]}
                />
                <TextField
                  label="Postcode"
                  autoComplete="postal-code"
                  value={office.postcode}
                  onChange={(e) => change(office.key, { postcode: e.target.value })}
                  required
                  error={form.fields[`offices.${index}.postcode`]}
                />
              </div>
              {offices.length > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="h-11 w-fit text-destructive"
                  onClick={() => setOffices((rows) => rows.filter((row) => row.key !== office.key))}
                >
                  <Trash2 aria-hidden /> Remove this office
                </Button>
              ) : null}
            </fieldset>
          ))}
          {offices.length < 10 ? (
            <Button
              type="button"
              variant="outline"
              className="h-11 w-fit"
              onClick={() => setOffices((rows) => [...rows, blankOffice()])}
            >
              <Plus aria-hidden /> Add another office
            </Button>
          ) : null}
        </div>
      )}
      <CheckGroup
        legend={individual ? "Areas of law you offer" : "Areas of law the firm offers"}
        options={areas.data
          .filter((area) => firm.register.regulator !== "iaa" || area.immigration)
          .map((area) => ({ value: area.id, label: area.name }))}
        value={areaIds}
        onChange={setAreaIds}
        error={form.fields.areaIds}
      />
      <FormError message={form.error} />
      <Button type="submit" size="touch" className="w-fit" disabled={form.busy}>
        {form.busy ? "Saving…" : saveLabel}
      </Button>
    </form>
  );
}
