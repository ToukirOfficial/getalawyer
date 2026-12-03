"use client";

import { use } from "react";
import { CallRoom } from "@/components/call-room";

export default function LawyerCallPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <CallRoom
      base={`/portal/bookings/${id}/call`}
      backHref={`/portal/bookings/${id}`}
      backLabel="Back to the booking"
    />
  );
}
