"use client";

import { useEffect, useRef } from "react";
import { io } from "socket.io-client";

/**
 * Tells a page that something it shows has changed, so it can ask the API again at once
 * instead of waiting for its next poll. A lawyer's socket uses their login; a client's uses
 * their booking link. Pages still poll, so a blocked socket only makes them a little slower.
 */
export function useRealtime(
  onChange: () => void,
  options: { booking?: string; enabled?: boolean } = {},
): void {
  const { booking, enabled = true } = options;
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!enabled) return;
    const socket = io({
      path: "/socket.io",
      addTrailingSlash: false,
      withCredentials: true,
      auth: booking ? { booking } : {},
      reconnectionDelayMax: 10_000,
    });
    const changed = () => latest.current();
    for (const event of ["request", "booking", "presence"]) socket.on(event, changed);
    // An open lawyer app counts as "still here" (PRD 5.3).
    const beat = window.setInterval(() => socket.emit("beat"), 60_000);
    return () => {
      window.clearInterval(beat);
      socket.close();
    };
  }, [booking, enabled]);
}
