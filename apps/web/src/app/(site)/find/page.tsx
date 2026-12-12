import type { Metadata } from "next";
import type { DirectoryDto, HomeDto } from "@gal/shared";
import { publicApi } from "@/lib/server-api";
import { DirectoryFilters, DirectoryResults, readSearch } from "@/components/directory";
import { EmptyState } from "@/components/states";

export const metadata: Metadata = {
  title: "Find a lawyer",
  description:
    "Verified UK law firms and lawyers with fixed prices. Filter by area of law, language and distance.",
};

export default async function FindPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const search = readSearch(await searchParams);
  const [home, result] = await Promise.all([
    publicApi<HomeDto>("/home"),
    publicApi<DirectoryDto>("/directory", search),
  ]);

  return (
    <div className="grid gap-6 py-8">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Find a lawyer</h1>
        <p className="mt-1 text-muted-foreground">
          Every firm and lawyer here is checked against their regulator’s register: the SRA, BSB,
          CILEx Regulation or IAA. Prices are shown up front.
        </p>
      </div>
      <DirectoryFilters action="/find" search={search} areas={home?.areas ?? []} />
      {result ? (
        <DirectoryResults action="/find" search={search} result={result} />
      ) : (
        <EmptyState title="That search did not work">
          One of the filters is not one we know. Clear the filters and try again.
        </EmptyState>
      )}
    </div>
  );
}
