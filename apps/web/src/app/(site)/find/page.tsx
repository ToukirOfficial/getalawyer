import type { Metadata } from "next";
import type { DirectoryDto, HomeDto } from "@gal/shared";
import { publicApi } from "@/lib/server-api";
import { DirectoryFilters, DirectoryResults, readSearch } from "@/components/directory";
import { EmptyState } from "@/components/states";
import { SearchPill } from "@/components/search-pill";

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
    <div className="relative grid gap-10 pt-10 pb-8 sm:pt-14">
      <div
        aria-hidden
        className="blob -top-40 left-1/2 -z-10 h-80 w-[min(56rem,100%)] -translate-x-1/2"
      />
      <div className="grid justify-items-start gap-5">
        <p className="chip h-8 px-3.5 text-[0.8125rem]">
          <span className="size-1.5 rounded-full bg-brand" aria-hidden />
          Every lawyer checked against their regulator
        </p>
        <h1 className="heading text-[clamp(2.75rem,5.5vw,4.5rem)]">
          Find a lawyer, <span className="accent">see the price first</span>
        </h1>
        <p className="max-w-2xl text-lg text-muted-foreground">
          Every firm and lawyer here is checked against their regulator’s register: the SRA, BSB,
          CILEx Regulation or IAA. Prices are shown up front.
        </p>
        <SearchPill
          tone="page"
          areas={home?.areas ?? []}
          defaults={search}
          keep={{ miles: search.miles, language: search.language, mode: search.mode }}
          className="mt-2"
        />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[17rem_1fr] lg:gap-8">
        <DirectoryFilters action="/find" search={search} sidebar />
        {result ? (
          <DirectoryResults action="/find" search={search} result={result} />
        ) : (
          <EmptyState title="That search did not work">
            One of the filters is not one we know. Clear the filters and try again.
          </EmptyState>
        )}
      </div>
    </div>
  );
}
