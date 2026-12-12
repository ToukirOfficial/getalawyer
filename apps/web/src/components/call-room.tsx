"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { DailyCall, DailyParticipant } from "@daily-co/daily-js";
import { Mic, MicOff, PhoneOff, SwitchCamera, Video, VideoOff } from "lucide-react";
import {
  BOOKING_STATUS_LABELS,
  type CallDto,
  type CallJoinDto,
  type LawyerCardDto,
} from "@gal/shared";
import { api, asApiError } from "@/lib/api";
import { formatTime } from "@/lib/format";
import { useRealtime } from "@/lib/realtime";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";
import { BrowserWarning, DeviceCheck } from "./device-check";
import { LawyerCard } from "./firm-card";
import { ErrorState, LoadingBlock } from "./states";
import { Button, buttonVariants } from "./ui/button";

const POLL_MS = 5000;
const WARNING_SECONDS = 120;

const clock = (seconds: number) => {
  const safe = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
};

/** One short, quiet tone for the 2-minute warning. */
function beep() {
  try {
    const audio = new AudioContext();
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.frequency.value = 660;
    volume.gain.value = 0.08;
    tone.connect(volume).connect(audio.destination);
    tone.start();
    tone.stop(audio.currentTime + 0.25);
    tone.onended = () => void audio.close();
  } catch {
    // No sound is fine: the banner still shows.
  }
}

function Picture({
  track,
  mirror,
  className,
  label,
}: {
  track: MediaStreamTrack | null;
  mirror?: boolean;
  className?: string;
  label: string;
}) {
  const element = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (element.current) element.current.srcObject = track ? new MediaStream([track]) : null;
  }, [track]);
  return (
    <video
      ref={element}
      autoPlay
      playsInline
      muted
      aria-label={label}
      className={cn("bg-black object-cover", mirror && "-scale-x-100", className)}
    />
  );
}

function Sound({ track }: { track: MediaStreamTrack | null }) {
  const element = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (element.current) element.current.srcObject = track ? new MediaStream([track]) : null;
  }, [track]);
  return <audio ref={element} autoPlay />;
}

const playable = (participant: DailyParticipant | undefined, kind: "video" | "audio") => {
  const track = participant?.tracks[kind];
  return track?.state === "playable" ? (track.persistentTrack ?? null) : null;
};

function RoundButton({
  label,
  onClick,
  danger,
  off,
  children,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  off?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "grid size-14 place-items-center rounded-full outline-none transition-colors focus-visible:ring-3 focus-visible:ring-white/70 [&_svg]:size-6",
        danger
          ? "bg-destructive text-white hover:bg-destructive/90"
          : off
            ? "bg-white text-black hover:bg-white/90"
            : "bg-white/15 text-white hover:bg-white/25",
      )}
    >
      {children}
    </button>
  );
}

/** C-15: the request was declined or ran out. No charge, and who else can talk now. */
function NotAnswered({ state, backHref }: { state: CallDto; backHref: string }) {
  const { data } = useApi<LawyerCardDto[]>("/public/talk-now/online");
  return (
    <div className="grid max-w-xl gap-5">
      <header className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          {state.status === "declined"
            ? `${state.otherName} cannot take your call right now`
            : `${state.otherName} did not answer in time`}
        </h1>
        <p className="rounded-xl border border-ok/40 bg-ok-soft px-4 py-3 font-medium text-ok">
          No charge. The hold on your card has been released.
        </p>
      </header>
      {data && data.length > 0 ? (
        <section aria-labelledby="others-heading" className="grid gap-3">
          <h2 id="others-heading" className="text-xl font-semibold tracking-tight">
            Other lawyers online now
          </h2>
          <ul className="grid gap-3">
            {data.map((lawyer) => (
              <LawyerCard key={lawyer.id} lawyer={lawyer} showFirm />
            ))}
          </ul>
        </section>
      ) : data ? (
        <p className="text-muted-foreground">
          Nobody else is online at the moment. You can book an appointment instead.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <Link href="/find" className={buttonVariants({ size: "touch" })}>
          Find a lawyer
        </Link>
        <Link href={backHref} className={buttonVariants({ variant: "outline", size: "touch" })}>
          Your request
        </Link>
      </div>
    </div>
  );
}

interface Live {
  /** Null in stand-in mode: there is no video service, only your own camera. */
  call: DailyCall | null;
  standIn: MediaStream | null;
}

/**
 * C-16 and P-22: the same room for the client and the lawyer. The clock comes from the
 * server, never pauses, warns at two minutes and ends the call at zero. Leaving and coming
 * back works until the end time.
 */
export function CallRoom({
  base,
  backHref,
  backLabel,
  booking,
  note,
}: {
  /** Wording for calls that are not bookings (the video check): no charges or refunds. */
  note?: { waiting: string; ended: string };
  /** The client's booking link, so their page hears about changes at once. */
  booking?: string;
  /** The call's API address: the client's link or the lawyer's booking. */
  base: string;
  backHref: string;
  backLabel: string;
}) {
  const [state, setState] = useState<CallDto>();
  const [loadError, setLoadError] = useState<ReturnType<typeof asApiError>>();
  /** The server's clock minus this device's. */
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [live, setLive] = useState<Live>();
  const [people, setPeople] = useState<Record<string, DailyParticipant>>({});
  const [joining, setJoining] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [left, setLeft] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [cameraOn, setCameraOn] = useState(true);
  const [cameras, setCameras] = useState(1);
  const warned = useRef(false);
  const current = useRef<Live>(undefined);

  const load = useCallback(async () => {
    try {
      const next = await api<CallDto>(base);
      setState(next);
      setOffset(new Date(next.now).getTime() - Date.now());
      setLoadError(undefined);
    } catch (error) {
      setLoadError(asApiError(error));
    }
  }, [base]);

  useRealtime(() => void load(), { booking });
  // While waiting for an answer the page asks more often: every second counts.
  const pollMs = state?.status === "requested" ? 2000 : POLL_MS;

  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    const poll = window.setInterval(() => void load(), pollMs);
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(poll);
      window.clearInterval(tick);
    };
  }, [load, pollMs]);

  const hangUp = useCallback(
    async (tell: boolean) => {
      const active = current.current;
      current.current = undefined;
      setLive(undefined);
      setPeople({});
      if (!active) return;
      for (const track of active.standIn?.getTracks() ?? []) track.stop();
      await active.call?.leave().catch(() => undefined);
      await active.call?.destroy().catch(() => undefined);
      if (tell) await api(`${base}/leave`, { method: "POST" }).catch(() => undefined);
    },
    [base],
  );

  // Leaving the page ends this side of the call.
  useEffect(() => () => void hangUp(false), [hangUp]);

  const serverNow = now + offset;
  const secondsLeft = state ? (new Date(state.endsAt).getTime() - serverNow) / 1000 : Infinity;
  /** Talk now: the clock only runs once both have joined and the call has started. */
  const notStarted = state?.type === "instant" && state.status !== "in_progress";
  const waitingForAnswer = state?.status === "requested";
  const over = !waitingForAnswer && (state?.phase === "over" || secondsLeft <= 0);

  // The end time, a no-show or a cancellation closes the room on this device too.
  useEffect(() => {
    if (!over || !live) return;
    const timer = window.setTimeout(() => void hangUp(false), 0);
    return () => window.clearTimeout(timer);
  }, [over, live, hangUp]);

  useEffect(() => {
    if (!live || notStarted || warned.current) return;
    if (secondsLeft > WARNING_SECONDS || secondsLeft <= 0) return;
    warned.current = true;
    beep();
  }, [live, notStarted, secondsLeft]);

  async function join() {
    setJoining(true);
    setProblem(undefined);
    try {
      // Stand-in: the camera comes first, so a blocked camera never counts as having joined.
      const media = state?.standIn
        ? await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
        : null;
      const pass = await api<CallJoinDto>(`${base}/join`, { method: "POST" }).catch(
        (error: unknown) => {
          for (const track of media?.getTracks() ?? []) track.stop();
          throw error;
        },
      );
      if (media || !pass.url || !pass.token) {
        current.current = {
          call: null,
          standIn:
            media ?? (await navigator.mediaDevices.getUserMedia({ video: true, audio: true })),
        };
      } else {
        const { default: Daily } = await import("@daily-co/daily-js");
        const call = Daily.createCallObject({ dailyConfig: { avoidEval: true } });
        const refresh = () => setPeople({ ...call.participants() });
        call
          .on("joined-meeting", refresh)
          .on("participant-joined", refresh)
          .on("participant-updated", refresh)
          .on("participant-left", refresh)
          .on("left-meeting", () => void hangUp(false))
          .on("camera-error", () =>
            setProblem(
              "Your camera or microphone is blocked. Allow both in your browser, then join again.",
            ),
          )
          .on("error", () => {
            setProblem("The call was cut off. You can join again.");
            void hangUp(false);
          });
        current.current = { call, standIn: null };
        await call.join({ url: pass.url, token: pass.token });
        const devices = await call.enumerateDevices().catch(() => ({ devices: [] }));
        setCameras(devices.devices.filter((device) => device.kind === "videoinput").length);
      }
      setMicOn(true);
      setCameraOn(true);
      setLeft(false);
      setLive(current.current);
      void load();
    } catch (error) {
      await hangUp(false);
      const name = error instanceof Error ? error.name : "";
      setProblem(
        name === "NotAllowedError" || name === "NotFoundError"
          ? "Your camera or microphone is blocked or missing. Use the test above to fix it, then join again."
          : asApiError(error).status
            ? asApiError(error).message
            : "The call could not be joined. Check your connection and try again.",
      );
    } finally {
      setJoining(false);
    }
  }

  function toggle(kind: "audio" | "video") {
    const next = kind === "audio" ? !micOn : !cameraOn;
    if (kind === "audio") {
      live?.call?.setLocalAudio(next);
      setMicOn(next);
    } else {
      live?.call?.setLocalVideo(next);
      setCameraOn(next);
    }
    for (const track of live?.standIn?.getTracks() ?? []) {
      if (track.kind === kind) track.enabled = next;
    }
  }

  if (loadError && !state) return <ErrorState error={loadError} onRetry={() => void load()} />;
  if (!state) return <LoadingBlock rows={4} />;

  const other = state.otherName;
  const back = (
    <Link href={backHref} className={buttonVariants({ variant: "outline", size: "touch" })}>
      {backLabel}
    </Link>
  );

  if (live) {
    const everyone = Object.values(people);
    const me = everyone.find((person) => person.local);
    const them = everyone.find((person) => !person.local);
    const myPicture = live.standIn
      ? cameraOn
        ? (live.standIn.getVideoTracks()[0] ?? null)
        : null
      : playable(me, "video");
    const theirPicture = playable(them, "video");
    const started = !notStarted && serverNow >= new Date(state.startsAt).getTime();
    const warning = !notStarted && secondsLeft <= WARNING_SECONDS;
    return (
      <div className="fixed inset-0 z-50 flex flex-col bg-neutral-950 text-white">
        <header className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <p className="truncate font-semibold">{other}</p>
            <p className="truncate text-sm text-white/70">{state.serviceName}</p>
          </div>
          <div
            role="timer"
            aria-label={started ? "Time left" : "Time until the start"}
            className={cn(
              "rounded-full px-4 py-1.5 text-lg font-semibold tabular-nums",
              warning ? "bg-destructive text-white" : "bg-white/10",
            )}
          >
            {started
              ? clock(secondsLeft)
              : notStarted
                ? `${state.minutes ?? ""} min, not started`
                : `Starts in ${clock((new Date(state.startsAt).getTime() - serverNow) / 1000)}`}
          </div>
        </header>

        <p
          role="alert"
          className={cn("px-4 text-center text-sm font-medium", !warning && "sr-only")}
        >
          {warning ? "Two minutes left. The call ends by itself when the time is up." : ""}
        </p>

        <div className="relative m-3 min-h-0 flex-1 overflow-hidden rounded-2xl bg-neutral-900 sm:m-4">
          {theirPicture ? (
            <Picture track={theirPicture} label={other} className="size-full" />
          ) : (
            <div className="grid size-full place-items-center p-6 text-center">
              <div className="grid max-w-sm gap-2">
                <p className="text-lg font-semibold">
                  {live.standIn
                    ? "Test mode: no video service is connected"
                    : them
                      ? `${other} has their camera off`
                      : `Waiting for ${other}`}
                </p>
                <p className="text-sm text-white/70">
                  {live.standIn
                    ? `${other} would appear here. Your own camera, the clock and the buttons work as in a real call.`
                    : them
                      ? "You can still hear each other."
                      : note
                        ? note.waiting
                        : state.type === "instant"
                          ? `The clock starts when you are both here. If they have not joined by ${formatTime(state.noShowAt)}, the call is closed and nothing is charged.`
                          : state.role === "client"
                            ? `If they have not joined by ${formatTime(state.noShowAt)}, you are refunded in full.`
                            : `If they have not joined by ${formatTime(state.noShowAt)}, it counts as the client not coming.`}
                </p>
              </div>
            </div>
          )}
          <Sound track={playable(them, "audio")} />
          <div className="absolute right-3 bottom-3 w-28 overflow-hidden rounded-xl border border-white/20 bg-neutral-800 sm:w-44">
            {myPicture ? (
              <Picture
                track={myPicture}
                mirror
                label="You"
                className="aspect-[3/4] w-full sm:aspect-video"
              />
            ) : (
              <p className="grid aspect-[3/4] place-items-center text-xs text-white/70 sm:aspect-video">
                Camera off
              </p>
            )}
          </div>
        </div>

        <footer className="flex items-center justify-center gap-4 px-4 pt-1 pb-5">
          <RoundButton
            label={micOn ? "Mute your microphone" : "Turn your microphone on"}
            off={!micOn}
            onClick={() => toggle("audio")}
          >
            {micOn ? <Mic aria-hidden /> : <MicOff aria-hidden />}
          </RoundButton>
          <RoundButton
            label={cameraOn ? "Turn your camera off" : "Turn your camera on"}
            off={!cameraOn}
            onClick={() => toggle("video")}
          >
            {cameraOn ? <Video aria-hidden /> : <VideoOff aria-hidden />}
          </RoundButton>
          {live.call && cameras > 1 ? (
            <RoundButton label="Switch camera" onClick={() => void live.call?.cycleCamera()}>
              <SwitchCamera aria-hidden />
            </RoundButton>
          ) : null}
          <RoundButton
            label="Leave the call"
            danger
            onClick={() => {
              setLeft(true);
              void hangUp(true);
            }}
          >
            <PhoneOff aria-hidden />
          </RoundButton>
        </footer>
      </div>
    );
  }

  if (waitingForAnswer && state.acceptBy) {
    const seconds = Math.max(0, Math.ceil((new Date(state.acceptBy).getTime() - serverNow) / 1000));
    return (
      <div className="grid max-w-xl gap-5">
        <header className="grid gap-2">
          <h1 className="text-3xl font-semibold tracking-tight">
            {state.role === "client" ? `Asking ${other}…` : `${other} is waiting for your answer`}
          </h1>
          <p className="text-muted-foreground">
            {state.role === "client"
              ? `${other} has 60 seconds to answer. Stay on this page: it moves on by itself.`
              : "Answer from the request card."}
          </p>
        </header>
        <p
          role="timer"
          aria-live="off"
          className="grid size-36 place-items-center rounded-full border-4 border-primary text-5xl font-bold tabular-nums"
        >
          {seconds}
        </p>
        <p className="rounded-xl bg-secondary px-4 py-3 text-sm">
          <strong>You&apos;re not charged until the call starts.</strong> If there is no answer, the
          hold on your card is released and you can pick another lawyer.
        </p>
        <BrowserWarning />
      </div>
    );
  }

  if (state.status === "declined" || state.status === "expired") {
    return state.role === "client" ? (
      <NotAnswered state={state} backHref={backHref} />
    ) : (
      <div className="grid max-w-xl gap-4">
        <h1 className="text-3xl font-semibold tracking-tight">This request has ended</h1>
        <p className="text-muted-foreground">The client was not charged.</p>
        {back}
      </div>
    );
  }

  if (over) {
    const ended = state.status === "completed" || state.status === "in_progress";
    return (
      <div className="grid max-w-xl gap-4">
        <h1 className="text-3xl font-semibold tracking-tight">
          {ended ? "The call has ended" : "There is no call to join"}
        </h1>
        <p className="text-muted-foreground">
          {note
            ? note.ended
            : ended
              ? state.role === "client"
                ? "Thank you. You can leave a review or report a problem from your booking page."
                : "The booking is marked completed."
              : state.status === "no_show_firm"
                ? state.type === "instant"
                  ? state.role === "client"
                    ? "The lawyer did not join in time. You have not been charged. We are sorry."
                    : "You did not join within 3 minutes, so the call was closed. The client was not charged."
                  : state.role === "client"
                    ? "The lawyer did not join, so you are refunded in full. We are sorry."
                    : "You did not join within the waiting time, so the client was refunded."
                : state.status === "no_show_client"
                  ? state.type === "instant"
                    ? state.role === "client"
                      ? "You did not join within 3 minutes, so the call was closed. You have not been charged."
                      : "The client did not join within 3 minutes. Nothing is charged and you are free for the next call."
                    : state.role === "client"
                      ? "You did not join within the waiting time, so the appointment was closed."
                      : "The client did not join within the waiting time."
                  : `This booking is ${BOOKING_STATUS_LABELS[state.status].toLowerCase()}.`}
        </p>
        {back}
      </div>
    );
  }

  const early = state.phase === "early" && serverNow < new Date(state.opensAt).getTime();
  return (
    <div className="grid max-w-xl gap-5">
      <header className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          {notStarted && state.role === "client"
            ? `${other} accepted. Join now`
            : `Video call with ${other}`}
        </h1>
        <p className="text-muted-foreground">
          {notStarted
            ? `${state.serviceName}. Join by ${formatTime(state.noShowAt)}: the ${state.minutes ?? ""} minutes start when you are both in the call${state.role === "client" ? ", and only then is your card charged" : ""}.`
            : `${state.serviceName}, ${formatTime(state.startsAt)} to ${formatTime(state.endsAt)} UK time. The call ends by itself at ${formatTime(state.endsAt)}.`}
        </p>
      </header>
      <BrowserWarning />
      <DeviceCheck />
      {left ? (
        <p className="rounded-xl border bg-muted/50 px-4 py-3 text-sm">
          You left the call. You can join again until {formatTime(state.endsAt)}.
        </p>
      ) : null}
      {problem ? (
        <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {problem}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button size="touch" disabled={early || joining} onClick={() => void join()}>
          <Video aria-hidden />
          {joining ? "Joining…" : left || state.youJoined ? "Join again" : "Join the call"}
        </Button>
        {back}
      </div>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {early
          ? `The room opens at ${formatTime(state.opensAt)}, 10 minutes before the start. This page turns the button on by itself.`
          : state.otherJoined
            ? `${other} is in the room.`
            : `${other} has not joined yet.`}{" "}
        Calls are never recorded.
      </p>
    </div>
  );
}
