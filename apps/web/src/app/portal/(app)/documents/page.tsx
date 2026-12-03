"use client";

import { type DocumentDto, type DocumentType, FIRM_MANAGERS, type TeamDto } from "@gal/shared";
import { useApi } from "@/lib/use-api";
import { PageHeader, useMe } from "@/components/app-shell";
import { DocumentRow, DocumentUploadForm } from "@/components/documents";
import { EmptyState, ErrorState, LoadingBlock } from "@/components/states";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function DocumentsPage() {
  const me = useMe();
  const manages = (FIRM_MANAGERS as readonly string[]).includes(me.role);
  const documents = useApi<DocumentDto[]>("/portal/documents");
  const team = useApi<TeamDto>(manages ? "/portal/members" : null);
  const lawyers = (team.data?.members ?? []).flatMap((member) =>
    member.lawyer ? [{ id: member.lawyer.id, name: member.name }] : [],
  );
  const types: DocumentType[] = manages
    ? lawyers.length
      ? ["insurance", "practising_certificate"]
      : ["insurance"]
    : me.lawyer
      ? ["practising_certificate"]
      : [];

  return (
    <>
      <PageHeader title="Documents">
        {manages
          ? "Your firm's insurance and each lawyer's practising certificate."
          : "Your practising certificate."}{" "}
        When one expires, the firm or lawyer is hidden until a new one is accepted.
      </PageHeader>
      <div className="grid gap-6">
        {documents.error ? (
          <ErrorState error={documents.error} onRetry={documents.reload} />
        ) : !documents.data ? (
          <LoadingBlock />
        ) : documents.data.length === 0 ? (
          <EmptyState title="No documents yet">Upload the first one below.</EmptyState>
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {documents.data.map((document) => (
              <DocumentRow key={document.id} document={document} />
            ))}
          </ul>
        )}
        {types.length > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle>Upload a new document</CardTitle>
              <CardDescription>
                Upload the renewal before the old one runs out. The old one stays on the list.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <DocumentUploadForm
                key={types.join()}
                types={types}
                lawyers={manages ? lawyers : []}
                onUploaded={documents.reload}
              />
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
