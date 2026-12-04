import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CallRoom } from "@/components/call-room";

// The address holds the client's secret link: keep it out of search engines and referrers.
export const metadata: Metadata = {
  title: "Your video call",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function ClientCallPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[\w-]{20,200}$/.test(token)) notFound();
  return (
    <div className="mx-auto max-w-2xl py-8 sm:py-12">
      <CallRoom
        booking={token}
        base={`/public/bookings/${token}/call`}
        backHref={`/booking/${token}`}
        backLabel="Back to your booking"
      />
    </div>
  );
}
