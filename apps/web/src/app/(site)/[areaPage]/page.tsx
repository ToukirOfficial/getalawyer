import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { DirectoryDto, PublicAreaDto } from "@gal/shared";
import { publicApi } from "@/lib/server-api";
import { DirectoryFilters, DirectoryResults, readSearch } from "@/components/directory";

type Props = {
  params: Promise<{ areaPage: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const SUFFIX = "-lawyer";

/** C-08: pages like /immigration-lawyer. Any other one-word address is a 404. */
async function loadArea(areaPage: string): Promise<PublicAreaDto | null> {
  if (!areaPage.endsWith(SUFFIX) || !/^[a-z0-9-]+$/.test(areaPage)) return null;
  return publicApi<PublicAreaDto>(`/areas/${areaPage.slice(0, -SUFFIX.length)}`);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const area = await loadArea((await params).areaPage);
  if (!area) return {};
  return {
    title: `${area.name} lawyers — talk now or book`,
    description:
      area.intro ??
      `Verified UK ${area.name.toLowerCase()} lawyers with fixed prices. Talk now or book a time.`,
    alternates: { canonical: `/${area.slug}${SUFFIX}` },
  };
}

export default async function AreaPage({ params, searchParams }: Props) {
  const { areaPage } = await params;
  const area = await loadArea(areaPage);
  if (!area) notFound();
  const action = `/${area.slug}${SUFFIX}`;
  const search = readSearch(await searchParams);
  const result = await publicApi<DirectoryDto>("/directory", { ...search, area: area.slug });
  if (!result) notFound();

  return (
    <div className="grid gap-6 py-8">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">{area.name} lawyers</h1>
        <p className="mt-2 max-w-2xl text-muted-foreground">
          {area.intro ??
            `Talk to a regulated ${area.name.toLowerCase()} lawyer now, or book a time. The price is shown before you start.`}
        </p>
        {area.crisis ? (
          <p className="mt-3 max-w-2xl rounded-lg border bg-warn-soft px-3 py-2.5 text-sm text-warn">
            This service is not for emergencies. If you or someone else is in immediate danger, call
            999.
          </p>
        ) : null}
      </div>
      <DirectoryFilters action={action} search={search} />
      <DirectoryResults action={action} search={search} result={result} />
    </div>
  );
}
