"use client";

import { useState } from "react";
import { toast } from "sonner";
import { FIRM_LEGAL_KEYS, LEGAL_KEYS, LEGAL_LABELS, type LegalDocumentDto } from "@gal/shared";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { useFormAction } from "@/lib/use-form";
import { PageHeader, useMe } from "@/components/app-shell";
import { FormError, TextAreaField, TextField } from "@/components/form";
import { ErrorState, LoadingBlock } from "@/components/states";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Editing = { key: (typeof LEGAL_KEYS)[number]; current?: LegalDocumentDto };

function PublishDialog({
  editing,
  canPublish,
  onClose,
  onSaved,
}: {
  editing: Editing | undefined;
  canPublish: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const form = useFormAction();
  const firmFacing = editing && (FIRM_LEGAL_KEYS as readonly string[]).includes(editing.key);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const data = new FormData(event.currentTarget);
    const ok = await form.run(() =>
      api(`/admin/legal/${editing.key}`, {
        method: "POST",
        json: { title: data.get("title"), body: data.get("body") },
      }),
    );
    if (ok) {
      toast.success("New version published.");
      onClose();
      onSaved();
    }
  }

  return (
    <Dialog open={editing !== undefined} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editing ? LEGAL_LABELS[editing.key] : ""}</DialogTitle>
          <DialogDescription>
            {editing?.current
              ? `Version ${editing.current.version}, published ${formatDate(editing.current.publishedAt)}. Saving publishes version ${editing.current.version + 1}; old versions are kept.`
              : "Not published yet. Saving publishes version 1."}
            {firmFacing && editing?.current
              ? " Every firm's owner is emailed and asked to accept it again."
              : ""}
          </DialogDescription>
        </DialogHeader>
        <form key={editing?.key} onSubmit={submit} className="grid gap-4" noValidate>
          <TextField
            label="Title"
            name="title"
            defaultValue={editing?.current?.title ?? (editing ? LEGAL_LABELS[editing.key] : "")}
            readOnly={!canPublish}
            required
            error={form.fields.title}
          />
          <TextAreaField
            label="Text"
            name="body"
            defaultValue={editing?.current?.body ?? ""}
            readOnly={!canPublish}
            required
            className="min-h-72"
            error={form.fields.body}
          />
          <FormError message={form.error} />
          {canPublish ? (
            <DialogFooter>
              <Button type="submit" size="touch" disabled={form.busy}>
                {form.busy ? "Publishing…" : "Publish new version"}
              </Button>
            </DialogFooter>
          ) : null}
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function LegalDocumentsPage() {
  const me = useMe();
  const canPublish = me.role === "platform_admin";
  const documents = useApi<LegalDocumentDto[]>("/admin/legal");
  const [editing, setEditing] = useState<Editing>();

  return (
    <>
      <PageHeader title="Legal documents">
        Each change is a new version. Earlier versions are kept, with who accepted them.
      </PageHeader>
      {documents.error ? (
        <ErrorState error={documents.error} onRetry={documents.reload} />
      ) : !documents.data ? (
        <LoadingBlock />
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {LEGAL_KEYS.map((key) => {
            const current = documents.data!.find((document) => document.key === key);
            return (
              <li key={key} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{current?.title ?? LEGAL_LABELS[key]}</p>
                  <p className="text-sm text-muted-foreground">
                    {current
                      ? `Version ${current.version} · published ${formatDate(current.publishedAt)}`
                      : "Not published yet"}
                  </p>
                </div>
                <Button
                  variant="outline"
                  className="h-11"
                  onClick={() => setEditing({ key, current })}
                >
                  {canPublish ? "Edit" : "Read"}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <PublishDialog
        editing={editing}
        canPublish={canPublish}
        onClose={() => setEditing(undefined)}
        onSaved={documents.reload}
      />
    </>
  );
}
