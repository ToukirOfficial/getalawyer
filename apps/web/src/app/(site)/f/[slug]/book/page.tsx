import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { FirmPageDto } from "@gal/shared";
import { publicApi } from "@/lib/server-api";
import { BookingFlow } from "@/components/booking-flow";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ service?: string }>;
};

export const metadata: Metadata = { title: "Book an appointment", robots: { index: false } };

/** The firm's own booking link (P-15): a booking made here is the firm's own client. */
export default async function FirmLinkPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const firm = /^[a-z0-9-]+$/.test(slug) ? await publicApi<FirmPageDto>(`/firms/${slug}`) : null;
  if (!firm) notFound();
  return (
    <BookingFlow firm={firm} source="firm_link" initialServiceId={(await searchParams).service} />
  );
}
