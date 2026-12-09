"use client";

import { use } from "react";
import { CallRoom } from "@/components/call-room";

export default function VideoCheckCallPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <CallRoom
      base={`/admin/video-checks/${id}/call`}
      backHref="/admin/availability"
      backLabel="Back to video checks"
      note={{
        waiting:
          "Ask them to hold their photo ID up to the camera. Nothing from the call is recorded.",
        ended:
          "Tick the video check on the account page if the camera was on and the ID matched the register.",
      }}
    />
  );
}
