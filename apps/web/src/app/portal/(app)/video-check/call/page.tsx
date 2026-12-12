"use client";

import { CallRoom } from "@/components/call-room";

export default function PortalVideoCheckCallPage() {
  return (
    <CallRoom
      base="/portal/video-check/call"
      backHref="/portal/video-check"
      backLabel="Back to your video check"
      note={{
        waiting: "Have your photo ID ready. The check takes a few minutes and nothing is recorded.",
        ended: "Thank you. We will email you once every check is done.",
      }}
    />
  );
}
