import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LEGAL_KEYS, type LegalDocumentDto, type LegalKey } from "@gal/shared";
import { formatDate } from "@/lib/format";
import { publicApi } from "@/lib/server-api";

type Props = { params: Promise<{ slug: string }> };

/** /legal/firm-terms → firm_terms. Anything that is not a legal document is a 404. */
async function loadDocument(slug: string): Promise<LegalDocumentDto | null> {
  const key = slug.replaceAll("-", "_") as LegalKey;
  return LEGAL_KEYS.includes(key) ? publicApi<LegalDocumentDto>(`/legal/${key}`) : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const document = await loadDocument((await params).slug);
  return document ? { title: document.title } : {};
}

export default async function LegalPage({ params }: Props) {
  const document = await loadDocument((await params).slug);
  if (!document) notFound();
  return (
    <article className="max-w-2xl py-8">
      <h1 className="text-3xl font-semibold tracking-tight">{document.title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Version {document.version} · {formatDate(document.publishedAt)}
      </p>
      <div className="mt-6 leading-relaxed whitespace-pre-line">{document.body}</div>
    </article>
  );
}
