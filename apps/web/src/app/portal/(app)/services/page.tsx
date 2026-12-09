"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { toast } from "sonner";
import {
  IAA_CATEGORIES,
  IAA_CATEGORY_LABELS,
  IAA_LEVELS,
  type IaaCategory,
  PRICE_TYPES,
  type PriceType,
  SERVICE_MODE_LABELS,
  SERVICE_MODES,
  type ServiceDto,
  type ServiceLawyerDto,
  type ServicesDto,
} from "@gal/shared";
import { api, asApiError } from "@/lib/api";
import { formatDuration, formatPounds, priceLine, toPence } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { useFormAction } from "@/lib/use-form";
import { PageHeader, useMe } from "@/components/app-shell";
import {
  CheckGroup,
  FormError,
  SelectField,
  TextAreaField,
  TextField,
  TickField,
} from "@/components/form";
import { EmptyState, ErrorState, LoadingBlock } from "@/components/states";
import { Pill } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const PRICE_TYPE_LABELS: Record<PriceType, string> = {
  paid: "Paid in full when booking",
  deposit: "Deposit when booking, the rest paid to you",
  free: "Free",
};
const DURATIONS = [15, 30, 45, 60, 75, 90, 105, 120];

/**
 * Who to offer in the lawyer list. The API makes the real check (PRD 5.10); this only hides
 * people it would refuse: on immigration work an IAA adviser needs the level and category,
 * and a CILEx lawyer needs our team's authorisation tick.
 */
function canOffer(
  lawyer: ServiceLawyerDto,
  immigration: boolean,
  level: number | null,
  category: IaaCategory | null,
): boolean {
  if (!immigration) return lawyer.regulator !== "iaa";
  if (lawyer.regulator === "iaa") {
    return (
      lawyer.iaaLevel !== null &&
      level !== null &&
      lawyer.iaaLevel >= level &&
      category !== null &&
      lawyer.iaaCategories.includes(category)
    );
  }
  if (lawyer.regulator === "cilex") return lawyer.immigrationAuthorised;
  return true;
}

function ServiceDialog({
  service,
  data,
  onClose,
  onSaved,
}: {
  /** "new" to add one. */
  service: ServiceDto | "new" | undefined;
  data: ServicesDto;
  onClose: () => void;
  onSaved: () => void;
}) {
  const form = useFormAction();
  const current = service === "new" ? undefined : service;
  const [priceType, setPriceType] = useState<PriceType>(current?.priceType ?? "paid");
  const [modes, setModes] = useState<string[]>(current?.modes ?? ["video"]);
  const [areaId, setAreaId] = useState<string>(current?.area.id ?? data.areas[0]?.id ?? "");
  const immigration = data.areas.find((a) => a.id === areaId)?.immigration ?? false;
  const iaaFirm = data.firm.regulator === "iaa";
  const levels = IAA_LEVELS.filter((l) => !iaaFirm || l <= (data.firm.iaaLevel ?? 3));
  const categories = IAA_CATEGORIES.filter((c) => !iaaFirm || data.firm.iaaCategories.includes(c));
  const [level, setLevel] = useState<number>(current?.requiredIaaLevel ?? levels[0] ?? 1);
  const [category, setCategory] = useState<IaaCategory>(
    current?.iaaCategory ?? categories[0] ?? "immigration",
  );
  const offered = data.lawyers.filter((lawyer) =>
    canOffer(lawyer, immigration, immigration ? level : null, immigration ? category : null),
  );
  const [lawyerIds, setLawyerIds] = useState<string[]>(
    current?.lawyerIds ?? offered.map((lawyer) => lawyer.id),
  );
  const chosen = lawyerIds.filter((id) => offered.some((lawyer) => lawyer.id === id));
  const limits = `Between ${formatPounds(data.limits.minPence)} and ${formatPounds(data.limits.maxPence)}.`;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = new FormData(event.currentTarget);
    const text = (name: string) => String(input.get(name) ?? "");
    const json = {
      name: text("name"),
      areaId,
      requiredIaaLevel: immigration ? level : null,
      iaaCategory: immigration ? category : null,
      description: text("description"),
      durationMinutes: Number(text("durationMinutes")),
      modes,
      priceType,
      pricePence: priceType === "free" ? 0 : toPence(text("price")),
      depositPence: priceType === "deposit" ? toPence(text("deposit")) : null,
      lawyerIds: chosen,
      included: text("included"),
      notIncluded: text("notIncluded"),
      keyStages: text("keyStages"),
      timescale: text("timescale"),
      vatNote: text("vatNote"),
      hidden: input.get("hidden") === "on",
    };
    const ok = await form.run(() =>
      current
        ? api(`/portal/services/${current.id}`, { method: "PUT", json })
        : api("/portal/services", { method: "POST", json }),
    );
    if (ok) {
      toast.success("Saved.");
      onClose();
      onSaved();
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{current ? `Edit ${current.name}` : "Add a service"}</DialogTitle>
          <DialogDescription>
            Clients see all of this before they book, as the SRA price rules ask.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <TextField
            label="Name"
            name="name"
            defaultValue={current?.name}
            maxLength={100}
            required
            error={form.fields.name}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              label="Area of law"
              name="areaId"
              value={areaId}
              onChange={(event) => setAreaId(event.target.value)}
              error={form.fields.areaId}
            >
              {data.areas.map((area) => (
                <option key={area.id} value={area.id}>
                  {area.name}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Length"
              name="durationMinutes"
              defaultValue={current?.durationMinutes ?? 30}
              error={form.fields.durationMinutes}
            >
              {DURATIONS.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {formatDuration(minutes)}
                </option>
              ))}
            </SelectField>
          </div>
          {immigration ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                label="IAA level needed"
                value={level}
                onChange={(event) => setLevel(Number(event.target.value))}
                hint="Only advisers at this level or above can deliver it."
                error={form.fields.requiredIaaLevel}
              >
                {levels.map((l) => (
                  <option key={l} value={l}>
                    Level {l}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label="IAA category"
                value={category}
                onChange={(event) => setCategory(event.target.value as IaaCategory)}
                error={form.fields.iaaCategory}
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {IAA_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </SelectField>
            </div>
          ) : null}
          <TextAreaField
            label="Short description"
            name="description"
            defaultValue={current?.description}
            maxLength={500}
            className="min-h-20"
            error={form.fields.description}
          />
          <CheckGroup
            legend="How the client can meet you"
            options={SERVICE_MODES.map((mode) => ({
              value: mode,
              label: SERVICE_MODE_LABELS[mode],
            }))}
            value={modes}
            onChange={setModes}
            error={form.fields.modes}
          />
          <SelectField
            label="Price"
            value={priceType}
            onChange={(event) => setPriceType(event.target.value as PriceType)}
            error={form.fields.priceType}
          >
            {PRICE_TYPES.map((type) => (
              <option key={type} value={type}>
                {PRICE_TYPE_LABELS[type]}
              </option>
            ))}
          </SelectField>
          {priceType !== "free" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label={priceType === "deposit" ? "Full price (£)" : "Price (£)"}
                name="price"
                inputMode="decimal"
                defaultValue={current && current.pricePence > 0 ? current.pricePence / 100 : ""}
                hint={limits}
                error={form.fields.pricePence}
              />
              {priceType === "deposit" ? (
                <TextField
                  label="Deposit (£)"
                  name="deposit"
                  inputMode="decimal"
                  defaultValue={current?.depositPence ? current.depositPence / 100 : ""}
                  hint="Paid when booking. Less than the full price."
                  error={form.fields.depositPence}
                />
              ) : null}
            </div>
          ) : null}
          <CheckGroup
            legend="Lawyers who deliver it"
            options={offered.map((lawyer) => ({ value: lawyer.id, label: lawyer.name }))}
            value={chosen}
            onChange={setLawyerIds}
            error={
              form.fields.lawyerIds ??
              (offered.length === 0
                ? "Nobody in the firm can deliver this yet. Check the IAA level and category."
                : undefined)
            }
          />
          <TextAreaField
            label="What is included"
            name="included"
            defaultValue={current?.included}
            maxLength={1000}
            className="min-h-20"
            error={form.fields.included}
          />
          <TextAreaField
            label="What is not included"
            name="notIncluded"
            defaultValue={current?.notIncluded ?? ""}
            maxLength={1000}
            className="min-h-20"
            hint="Optional. For example court fees."
            error={form.fields.notIncluded}
          />
          <TextAreaField
            label="Key stages"
            name="keyStages"
            defaultValue={current?.keyStages ?? ""}
            maxLength={1000}
            className="min-h-20"
            hint="Optional."
            error={form.fields.keyStages}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Typical timescale"
              name="timescale"
              defaultValue={current?.timescale ?? ""}
              maxLength={300}
              hint="Optional."
              error={form.fields.timescale}
            />
            <TextField
              label="VAT note"
              name="vatNote"
              defaultValue={current?.vatNote ?? ""}
              maxLength={200}
              hint='For example "Price includes VAT".'
              error={form.fields.vatNote}
            />
          </div>
          <TickField name="hidden" defaultChecked={current?.hidden}>
            Hide this service from clients for now.
          </TickField>
          <FormError message={form.error} />
          <DialogFooter>
            <Button type="submit" size="touch" disabled={form.busy}>
              {form.busy ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function ServicesPage() {
  const individual = useMe().firm?.accountType === "individual";
  const services = useApi<ServicesDto>("/portal/services");
  const [editing, setEditing] = useState<ServiceDto | "new">();
  const [moving, setMoving] = useState(false);
  const data = services.data;
  const ready = data ? data.areas.length > 0 && data.lawyers.length > 0 : false;

  async function move(index: number, by: -1 | 1) {
    if (!data) return;
    const ids = data.services.map((service) => service.id);
    const target = index + by;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target]!, ids[index]!];
    setMoving(true);
    try {
      await api("/portal/services/order", { method: "PUT", json: { ids } });
      services.reload();
    } catch (e) {
      toast.error(asApiError(e).message);
    } finally {
      setMoving(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Services"
        action={
          ready ? (
            <Button size="touch" onClick={() => setEditing("new")}>
              <Plus aria-hidden /> Add service
            </Button>
          ) : null
        }
      >
        What clients can book, in the order they see it.
      </PageHeader>
      {services.error ? (
        <ErrorState error={services.error} onRetry={services.reload} />
      ) : !data ? (
        <LoadingBlock />
      ) : !ready ? (
        <EmptyState title="Two things are needed first">
          A service needs an area of law and a lawyer to deliver it.{" "}
          {data.areas.length === 0 ? (
            <Link href="/portal/firm" className="font-medium text-primary underline">
              Pick your areas of law
            </Link>
          ) : (
            <Link
              href={individual ? "/portal/settings" : "/portal/team"}
              className="font-medium text-primary underline"
            >
              {individual ? "Add your lawyer details" : "Invite a lawyer"}
            </Link>
          )}
          .
        </EmptyState>
      ) : data.services.length === 0 ? (
        <EmptyState
          title="No services yet"
          action={
            <Button size="touch" onClick={() => setEditing("new")}>
              Add your first service
            </Button>
          }
        >
          Add what you offer, with a fixed price, so clients can book it.
        </EmptyState>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {data.services.map((service, index) => (
            <li key={service.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1 basis-56">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {service.name}
                  {service.hidden ? <Pill label="Hidden" tone="quiet" /> : null}
                </p>
                <p className="text-sm text-muted-foreground">
                  {service.area.name} · {formatDuration(service.durationMinutes)} ·{" "}
                  {service.modes.map((mode) => SERVICE_MODE_LABELS[mode]).join(", ")}
                </p>
              </div>
              <p className="font-medium tabular-nums">{priceLine(service)}</p>
              <div className="flex gap-1">
                <Button
                  variant="ghost"
                  size="icon-lg"
                  className="size-11"
                  aria-label={`Move ${service.name} up`}
                  disabled={moving || index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp className="size-4.5" aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-lg"
                  className="size-11"
                  aria-label={`Move ${service.name} down`}
                  disabled={moving || index === data.services.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown className="size-4.5" aria-hidden />
                </Button>
                <Button variant="outline" className="h-10" onClick={() => setEditing(service)}>
                  Edit
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {data ? (
        <p className="mt-6 text-sm text-muted-foreground">
          Prices for talking to a lawyer straight away are under{" "}
          <Link href="/portal/talk-now-prices" className="font-medium text-primary underline">
            Prices and rules
          </Link>
          .
        </p>
      ) : null}
      {editing && data ? (
        <ServiceDialog
          key={editing === "new" ? "new" : editing.id}
          service={editing}
          data={data}
          onClose={() => setEditing(undefined)}
          onSaved={services.reload}
        />
      ) : null}
    </>
  );
}
