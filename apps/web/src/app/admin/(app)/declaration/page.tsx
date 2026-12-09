"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { LegalDocumentDto } from "@gal/shared";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { useFormAction } from "@/lib/use-form";
import { PageHeader, useReloadMe } from "@/components/app-shell";
import { FormError, TickField } from "@/components/form";
import { ErrorState, LoadingBlock } from "@/components/states";
import { Button, buttonVariants } from "@/components/ui/button";

/** A-25: a verifier reads and accepts the declaration before their first check. */
export default function DeclarationPage() {
  const router = useRouter();
  const reloadMe = useReloadMe();
  const declaration = useApi<LegalDocumentDto & { accepted: boolean }>("/admin/declaration");
  const [ticked, setTicked] = useState(false);
  const form = useFormAction();
  const data = declaration.data;

  async function accept() {
    if (!ticked) return form.setError("Tick the box to accept.");
    const ok = await form.run(() => api("/admin/declaration/accept", { method: "POST" }));
    if (ok) {
      toast.success("Accepted. You can start checking.");
      reloadMe();
      router.replace("/admin/verification");
    }
  }

  return (
    <>
      <PageHeader title="Verifier declaration">
        Read this before your first check. Every firm and lawyer page you open is recorded.
      </PageHeader>
      {declaration.error ? (
        <ErrorState error={declaration.error} onRetry={declaration.reload} />
      ) : !data ? (
        <LoadingBlock rows={2} />
      ) : (
        <div className="grid max-w-2xl gap-4">
          <section className="rounded-xl border bg-card px-4 py-4">
            <h2 className="font-medium">
              {data.title}{" "}
              <span className="text-sm font-normal text-muted-foreground">
                version {data.version}
              </span>
            </h2>
            <p className="mt-3 text-sm whitespace-pre-wrap">{data.body}</p>
            <p className="mt-3 text-xs text-muted-foreground">
              Published {formatDate(data.publishedAt)}
            </p>
          </section>
          {data.accepted ? (
            <Link
              href="/admin/verification"
              className={buttonVariants({ size: "touch", className: "w-fit" })}
            >
              Go to the verification queue
            </Link>
          ) : (
            <>
              <TickField checked={ticked} onChange={(e) => setTicked(e.target.checked)}>
                I have read the declaration and will follow it.
              </TickField>
              <FormError message={form.error} />
              <Button size="touch" className="w-fit" disabled={form.busy} onClick={accept}>
                {form.busy ? "Saving…" : "Accept and start"}
              </Button>
            </>
          )}
        </div>
      )}
    </>
  );
}
