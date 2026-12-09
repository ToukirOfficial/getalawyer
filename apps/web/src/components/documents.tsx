"use client";

import { useState } from "react";
import { FileText } from "lucide-react";
import { toast } from "sonner";
import {
  DOCUMENT_TYPE_LABELS,
  type DocumentDto,
  type DocumentType,
  MAX_UPLOAD_MB,
} from "@gal/shared";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useFormAction } from "@/lib/use-form";
import { FormError, TextField } from "./form";
import { DocumentStatusBadge } from "./status-badge";
import { Button } from "./ui/button";
import { Label } from "./ui/label";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";

export function daysLeftText(document: DocumentDto): string {
  if (document.daysLeft < 0) return `Expired ${formatDate(document.expiresOn)}`;
  if (document.daysLeft === 0) return "Expires today";
  return `Expires ${formatDate(document.expiresOn)} · ${document.daysLeft} ${document.daysLeft === 1 ? "day" : "days"} left`;
}

/** One document: what it is, whose, its file, its status and the days left. */
export function DocumentRow({
  document,
  children,
}: {
  document: DocumentDto;
  children?: React.ReactNode;
}) {
  const soon = document.daysLeft >= 0 && document.daysLeft <= 30;
  return (
    <li className="flex flex-wrap items-start gap-3 px-4 py-3">
      <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-secondary-foreground">
        <FileText className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {DOCUMENT_TYPE_LABELS[document.type]}
          <DocumentStatusBadge status={document.status} />
        </p>
        <p className="text-sm text-muted-foreground">
          {document.lawyer ? `${document.lawyer.name} · ` : ""}
          <span className={soon || document.daysLeft < 0 ? "font-medium text-warn" : undefined}>
            {daysLeftText(document)}
          </span>
        </p>
        {document.rejectionReason ? (
          <p className="mt-1 text-sm text-destructive">Reason: {document.rejectionReason}</p>
        ) : null}
        <a
          href={`/api/files/${document.fileId}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-11 max-w-full items-center truncate text-sm text-primary underline underline-offset-4"
        >
          Open {document.fileName}
        </a>
      </div>
      {children ? <div className="flex gap-2">{children}</div> : null}
    </li>
  );
}

/** Upload insurance or a practising certificate with its expiry date. */
export function DocumentUploadForm({
  types,
  lawyers = [],
  onUploaded,
}: {
  types: DocumentType[];
  /** For managers: whose certificate it is. A lawyer's own upload needs none. */
  lawyers?: { id: string; name: string }[];
  onUploaded: () => void;
}) {
  const [type, setType] = useState<DocumentType>(types[0] ?? "insurance");
  const form = useFormAction();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const data = new FormData(element);
    const file = data.get("file");
    if (!(file instanceof File) || file.size === 0) return form.setError("Choose a file.");
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      return form.setError(`${file.name} is over ${MAX_UPLOAD_MB} MB. Choose a smaller file.`);
    }
    data.set("type", type);
    if (type === "insurance" || !data.get("lawyerId")) data.delete("lawyerId");
    const ok = await form.run(() => api("/portal/documents", { method: "POST", body: data }));
    if (ok) {
      toast.success("Uploaded. We check it and email you if anything is wrong.");
      element.reset();
      onUploaded();
    }
  }

  return (
    <form onSubmit={submit} className="grid max-w-xl gap-4" noValidate>
      {types.length > 1 ? (
        <div className="grid gap-1.5">
          <Label htmlFor="document-type">Document</Label>
          <NativeSelect
            id="document-type"
            value={type}
            onChange={(e) => setType(e.target.value as DocumentType)}
            className="w-full [&_select]:h-11 [&_select]:text-base"
          >
            {types.map((t) => (
              <NativeSelectOption key={t} value={t}>
                {DOCUMENT_TYPE_LABELS[t]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      ) : null}
      {type === "practising_certificate" && lawyers.length > 0 ? (
        <div className="grid gap-1.5">
          <Label htmlFor="document-lawyer">Lawyer</Label>
          <NativeSelect
            id="document-lawyer"
            name="lawyerId"
            className="w-full [&_select]:h-11 [&_select]:text-base"
          >
            {lawyers.map((lawyer) => (
              <NativeSelectOption key={lawyer.id} value={lawyer.id}>
                {lawyer.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      ) : null}
      <TextField
        label="File"
        name="file"
        type="file"
        accept="application/pdf,image/jpeg,image/png"
        required
        hint={`PDF, JPG or PNG, up to ${MAX_UPLOAD_MB} MB. Only your firm and our team can open it.`}
        className="h-auto py-2"
      />
      <TextField
        label="Expiry date"
        name="expiresOn"
        type="date"
        required
        hint="We remind you 30 days before."
        error={form.fields.expiresOn}
      />
      <FormError message={form.error} />
      <Button type="submit" size="touch" className="w-fit" disabled={form.busy}>
        {form.busy ? "Uploading…" : "Upload"}
      </Button>
    </form>
  );
}
