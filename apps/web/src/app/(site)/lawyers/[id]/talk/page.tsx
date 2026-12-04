import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { TalkNowOptionsDto } from "@gal/shared";
import { publicApi } from "@/lib/server-api";
import { TalkNowFlow } from "@/components/talk-now-flow";

export const metadata: Metadata = {
  title: "Talk to a lawyer now",
  robots: { index: false, follow: false },
};

export default async function TalkNowPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const options = /^[0-9a-f-]{36}$/.test(id)
    ? await publicApi<TalkNowOptionsDto>(`/lawyers/${id}/talk-now`)
    : null;
  if (!options) notFound();
  return <TalkNowFlow options={options} />;
}
