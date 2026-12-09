"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { BellRing, PhoneIncoming, X } from "lucide-react";
import type { IncomingRequestDto, PresenceDto, PushStateDto } from "@gal/shared";
import { api, ApiError, asApiError } from "@/lib/api";
import { formatPounds } from "@/lib/format";
import { useRealtime } from "@/lib/realtime";
import { useApi } from "@/lib/use-api";
import { useFormAction } from "@/lib/use-form";
import { cn } from "@/lib/utils";
import { useMe } from "./app-shell";
import { FormError } from "./form";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card";

const never = () => () => undefined;

/** Two short tones, the way a phone rings. Silent if the browser will not play sound yet. */
function ring() {
  try {
    const audio = new AudioContext();
    for (const [index, pitch] of [880, 1100].entries()) {
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      tone.frequency.value = pitch;
      volume.gain.value = 0.12;
      tone.connect(volume).connect(audio.destination);
      tone.start(audio.currentTime + index * 0.22);
      tone.stop(audio.currentTime + index * 0.22 + 0.18);
    }
    window.setTimeout(() => void audio.close(), 800);
  } catch {
    // The card and the vibration still show.
  }
}

/**
 * P-20: the request takes over the whole screen wherever the lawyer is in the portal, with
 * the client, what it is about, the price, a 60-second countdown, sound and vibration.
 */
function Incoming({ request, onDone }: { request: IncomingRequestDto; onDone: () => void }) {
  const router = useRouter();
  const form = useFormAction();
  // The server's clock minus this device's, fixed when the request arrives.
  const [offset] = useState(() => new Date(request.now).getTime() - Date.now());
  const [now, setNow] = useState(() => Date.now());
  const accept = useRef<HTMLButtonElement>(null);
  const seconds = Math.max(
    0,
    Math.ceil((new Date(request.acceptBy).getTime() - (now + offset)) / 1000),
  );

  useEffect(() => {
    accept.current?.focus();
    ring();
    navigator.vibrate?.([300, 150, 300]);
    const clock = window.setInterval(() => setNow(Date.now()), 250);
    const bell = window.setInterval(() => {
      ring();
      navigator.vibrate?.([300, 150, 300]);
    }, 3000);
    return () => {
      window.clearInterval(clock);
      window.clearInterval(bell);
    };
  }, []);

  useEffect(() => {
    if (seconds > 0) return;
    const timer = window.setTimeout(onDone, 0);
    return () => window.clearTimeout(timer);
  }, [seconds, onDone]);

  const answer = (action: "accept" | "decline") =>
    form.run(async () => {
      try {
        await api(`/portal/talk-now/${request.id}/${action}`, { method: "POST" });
      } catch (error) {
        // Too late: the request has gone. Close the card and say why on the next screen.
        if (asApiError(error).status === 409) {
          onDone();
          return;
        }
        throw error;
      }
      onDone();
      if (action === "accept") router.push(`/portal/bookings/${request.id}/call`);
    });

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="incoming-title"
      aria-describedby="incoming-about"
      className="fixed inset-0 z-[60] grid place-items-center overflow-y-auto bg-primary p-4 text-primary-foreground"
    >
      <div className="grid w-full max-w-md gap-6 text-center">
        <div className="grid justify-items-center gap-3">
          <span className="grid size-16 place-items-center rounded-full bg-primary-foreground/15 motion-safe:animate-pulse">
            <PhoneIncoming className="size-8" aria-hidden />
          </span>
          <p className="text-sm font-medium opacity-80">Someone wants to talk now</p>
          <h2 id="incoming-title" className="text-3xl font-bold tracking-tight">
            {request.clientName}
          </h2>
          <p className="flex flex-wrap items-center justify-center gap-2">
            {request.serviceName.replace(/^Talk now: /, "")}
            <span className="font-semibold tabular-nums">{formatPounds(request.pricePence)}</span>
            {request.isNewClient ? (
              <Badge className="bg-primary-foreground text-primary">New client</Badge>
            ) : null}
          </p>
        </div>
        {request.summary ? (
          <p
            id="incoming-about"
            className="max-h-40 overflow-y-auto rounded-xl bg-primary-foreground/10 p-4 text-left text-sm whitespace-pre-line"
          >
            {request.summary}
          </p>
        ) : (
          <p id="incoming-about" className="sr-only">
            No summary given.
          </p>
        )}
        <p role="timer" aria-live="off" className="text-5xl font-bold tabular-nums">
          {seconds}
          <span className="ml-1 text-lg font-medium opacity-80">seconds to answer</span>
        </p>
        <FormError message={form.error} />
        <div className="grid grid-cols-2 gap-3">
          <Button
            size="touch"
            variant="outline"
            className="h-14 border-primary-foreground/40 bg-transparent text-base text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
            disabled={form.busy}
            onClick={() => void answer("decline")}
          >
            <X aria-hidden /> Decline
          </Button>
          <Button
            ref={accept}
            size="touch"
            className="h-14 bg-primary-foreground text-base text-primary hover:bg-primary-foreground/90"
            disabled={form.busy}
            onClick={() => void answer("accept")}
          >
            <PhoneIncoming aria-hidden /> Accept
          </Button>
        </div>
        <p className="text-sm opacity-80">
          Accept and you both have 3 minutes to join. The client pays only when the call starts.
        </p>
      </div>
    </div>
  );
}

/**
 * Lives in the portal for every lawyer: keeps the "still here" heartbeat going, listens for
 * talk-now requests and shows them. Other roles get nothing.
 */
export function LawyerLive() {
  const me = useMe();
  // Staff looking at a firm read-only never go online or take calls for its lawyer.
  const isLawyer = Boolean(me.lawyer) && !me.viewing;
  const [request, setRequest] = useState<IncomingRequestDto | null>(null);

  const check = useCallback(async () => {
    try {
      const answer = await api<{ request: IncomingRequestDto | null }>("/portal/talk-now/incoming");
      setRequest((current) =>
        current && answer.request && current.id === answer.request.id ? current : answer.request,
      );
    } catch {
      // The next check tries again.
    }
  }, []);

  useRealtime(() => void check(), { enabled: isLawyer });

  useEffect(() => {
    if (!isLawyer) return;
    const first = window.setTimeout(() => void check(), 0);
    // Behind the live socket: a slower check, and the heartbeat for an app left open.
    const poll = window.setInterval(() => void check(), 10_000);
    const beat = window.setInterval(
      () => void api("/portal/presence/beat", { method: "POST" }).catch(() => undefined),
      60_000,
    );
    if ("serviceWorker" in navigator)
      void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(poll);
      window.clearInterval(beat);
    };
  }, [isLawyer, check]);

  const done = useCallback(() => {
    setRequest(null);
    void check();
  }, [check]);

  return request ? <Incoming key={request.id} request={request} onDone={done} /> : null;
}

const toBytes = (key: string): Uint8Array<ArrayBuffer> => {
  const padded = `${key}${"=".repeat((4 - (key.length % 4)) % 4)}`
    .replaceAll("-", "+")
    .replaceAll("_", "/");
  const raw = window.atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let index = 0; index < raw.length; index++) bytes[index] = raw.charCodeAt(index);
  return bytes;
};

/** P-21: alerts on this device when the app is closed. */
function PushToggle() {
  const supported = useSyncExternalStore(
    never,
    () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window,
    () => false,
  );
  const { data } = useApi<PushStateDto>("/portal/push");
  const [on, setOn] = useState(false);
  const form = useFormAction();

  useEffect(() => {
    if (!supported) return;
    void navigator.serviceWorker
      .getRegistration("/sw.js")
      .then((registration) => registration?.pushManager.getSubscription())
      .then((subscription) => setOn(Boolean(subscription) && Notification.permission === "granted"))
      .catch(() => undefined);
  }, [supported]);

  async function enable() {
    if (!data?.publicKey) return;
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      throw new ApiError(
        0,
        "Alerts are blocked for this site. Allow notifications in your browser's site settings, then try again.",
      );
    }
    const registration = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: toBytes(data.publicKey),
    });
    await api("/portal/push/subscriptions", { method: "POST", json: subscription.toJSON() });
    setOn(true);
  }

  async function disable() {
    const registration = await navigator.serviceWorker.getRegistration("/sw.js");
    const subscription = await registration?.pushManager.getSubscription();
    if (subscription) {
      await api("/portal/push/subscriptions", {
        method: "DELETE",
        json: { endpoint: subscription.endpoint },
      });
      await subscription.unsubscribe();
    }
    setOn(false);
  }

  return (
    <div className="grid gap-2 border-t pt-4">
      <p className="flex items-center gap-2 font-medium text-foreground">
        <BellRing className="size-4 shrink-0" aria-hidden /> Alerts on this device
      </p>
      {!supported ? (
        <p>
          This browser cannot show alerts. On an iPhone, add this page to your Home Screen first
          (Share, then Add to Home Screen) and open it from there.
        </p>
      ) : data && !data.publicKey ? (
        <p>Alerts with the app closed are not set up on this server yet.</p>
      ) : (
        <>
          <p>
            {on
              ? "This device rings for talk-now requests and new bookings, even with the app closed."
              : "Turn this on so requests reach you with the app closed. Installing the app (your browser's Install or Add to Home Screen) makes it one tap away."}
          </p>
          <FormError message={form.error} />
          <Button
            variant="outline"
            className="h-11 w-fit"
            disabled={form.busy || !data}
            onClick={() => void form.run(on ? disable : enable)}
          >
            {on ? "Turn alerts off" : "Turn alerts on"}
          </Button>
        </>
      )}
    </div>
  );
}

/** P-19: one big switch. Says why when it cannot be turned on (PRD 5.3). */
export function OnlineSwitch() {
  const { data, reload } = useApi<PresenceDto>("/portal/presence");
  const [saved, setSaved] = useState<PresenceDto>();
  const form = useFormAction();
  useRealtime(reload);
  const state = saved ?? data;
  // A reload (after a call, say) is newer than what the switch last saved.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- newer data replaces the saved answer
    setSaved(undefined);
  }, [data]);

  const online = state?.status === "online";
  const busy = state?.status === "busy";
  const blocked = (state?.blockers.length ?? 0) > 0;
  const toggle = () =>
    form.run(async () => {
      setSaved(
        await api<PresenceDto>("/portal/presence", { method: "PUT", json: { online: !online } }),
      );
    });

  return (
    <Card className={cn(online && "border-ok/50")}>
      <CardHeader>
        <CardDescription>Talk now</CardDescription>
        <CardTitle className="flex flex-wrap items-center justify-between gap-3">
          <span id="online-label">
            {busy ? "On a request or call" : online ? "You are online" : "You are offline"}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={online || busy}
            aria-labelledby="online-label"
            disabled={!state || form.busy || busy || (blocked && !online)}
            onClick={() => void toggle()}
            className={cn(
              "relative h-11 w-20 shrink-0 rounded-full outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60",
              online || busy ? "bg-ok" : "bg-muted-foreground/40",
            )}
          >
            <span
              className={cn(
                "absolute top-1 left-1 size-9 rounded-full bg-white shadow transition-transform motion-reduce:transition-none",
                (online || busy) && "translate-x-9",
              )}
            />
          </button>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm text-muted-foreground">
        {blocked && !online && !busy ? (
          <div>
            <p className="font-medium text-foreground">You cannot go online yet:</p>
            <ul className="mt-1 list-disc pl-5">
              {state?.blockers.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
        ) : (
          <p>
            {busy
              ? "Clients see you as busy until this request or call ends."
              : online
                ? "Clients can ask to talk to you now. Keep this app open: after 15 minutes closed you go offline by yourself."
                : "Switch on when you can take a video call straight away. You have 60 seconds to answer each request."}
          </p>
        )}
        <FormError message={form.error} />
        <PushToggle />
      </CardContent>
    </Card>
  );
}
