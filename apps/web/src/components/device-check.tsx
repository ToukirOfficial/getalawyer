"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Camera, CircleAlert, CircleCheck, Mic, TriangleAlert } from "lucide-react";
import { Button } from "./ui/button";

const IN_APP = /FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|TikTok|Snapchat|LinkedInApp/i;
const never = () => () => undefined;

/** C-13: null = fine. Read on the device only, so the server render says nothing. */
function browserProblem(): "in_app" | "unsupported" | null {
  if (IN_APP.test(navigator.userAgent)) return "in_app";
  if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
    return "unsupported";
  }
  return null;
}

/** Tells the person to switch browser before they waste time on a call that cannot work. */
export function BrowserWarning() {
  const problem = useSyncExternalStore(never, browserProblem, () => null);
  const [copied, setCopied] = useState(false);
  if (!problem) return null;
  return (
    <div
      role="alert"
      className="grid gap-2 rounded-xl border border-warn/40 bg-warn-soft p-4 text-sm text-warn"
    >
      <p className="flex items-center gap-2 font-semibold">
        <TriangleAlert className="size-4 shrink-0" aria-hidden />
        Video calls will not work in this browser
      </p>
      <p>
        {problem === "in_app"
          ? "You opened this page inside another app. Open it in Safari on an iPhone, or Chrome on Android or a computer."
          : "Use the latest Safari on an iPhone or iPad, or Chrome on Android or a computer."}
      </p>
      <Button
        variant="outline"
        className="h-11 w-fit bg-background text-foreground"
        onClick={() =>
          void navigator.clipboard?.writeText(window.location.href).then(() => setCopied(true))
        }
      >
        {copied ? "Link copied" : "Copy the link to this page"}
      </Button>
    </div>
  );
}

const HELP: Record<string, string> = {
  NotAllowedError:
    "Your browser is blocking the camera and microphone. Tap the camera or lock icon next to the address, choose Allow for both, then try again. On an iPhone: Settings, Safari, Camera and Microphone.",
  NotFoundError:
    "We could not find a camera or microphone. Plug one in or use a phone, then try again.",
  NotReadableError:
    "Another app is using your camera or microphone. Close other video apps, then try again.",
};

type State =
  | { step: "idle" | "asking" }
  | { step: "on"; stream: MediaStream }
  | { step: "failed"; help: string };

/**
 * C-12: shows the person their own picture and a moving bar for their voice, with plain help
 * when the browser blocks either. Nothing leaves the device.
 */
export function DeviceCheck() {
  const [state, setState] = useState<State>({ step: "idle" });
  const [level, setLevel] = useState(0);
  const [heard, setHeard] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = state.step === "on" ? state.stream : null;

  async function start() {
    setState({ step: "asking" });
    try {
      const media = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      setState({ step: "on", stream: media });
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      setState({
        step: "failed",
        help:
          HELP[name] ??
          "The camera and microphone could not be turned on. Check your browser's settings and try again.",
      });
    }
  }

  useEffect(() => {
    if (!stream) return;
    if (video.current) video.current.srcObject = stream;
    const audio = new AudioContext();
    const analyser = audio.createAnalyser();
    analyser.fftSize = 256;
    audio.createMediaStreamSource(stream).connect(analyser);
    const samples = new Uint8Array(analyser.frequencyBinCount);
    const timer = window.setInterval(() => {
      analyser.getByteTimeDomainData(samples);
      const loudest = samples.reduce((max, value) => Math.max(max, Math.abs(value - 128)), 0);
      const now = Math.min(100, Math.round((loudest / 64) * 100));
      setLevel(now);
      if (now > 20) setHeard(true);
    }, 120);
    return () => {
      window.clearInterval(timer);
      void audio.close();
      for (const track of stream.getTracks()) track.stop();
    };
  }, [stream]);

  if (state.step === "failed") {
    return (
      <div role="alert" className="grid gap-3 rounded-xl border border-destructive/30 p-4 text-sm">
        <p className="flex items-center gap-2 font-semibold text-destructive">
          <CircleAlert className="size-4 shrink-0" aria-hidden />
          Camera and microphone are not working yet
        </p>
        <p>{state.help}</p>
        <Button className="h-11 w-fit" onClick={start}>
          Try again
        </Button>
      </div>
    );
  }

  if (state.step !== "on") {
    return (
      <div className="grid gap-3 rounded-xl border p-4 text-sm">
        <p className="font-semibold">Test your camera and microphone</p>
        <p className="text-muted-foreground">
          Your browser will ask for permission. Choose Allow. Only you see this test.
        </p>
        <Button
          variant="outline"
          className="h-11 w-fit"
          disabled={state.step === "asking"}
          onClick={start}
        >
          <Camera aria-hidden />
          {state.step === "asking" ? "Waiting for permission…" : "Turn on camera and microphone"}
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-3 rounded-xl border p-4 text-sm">
      <video
        ref={video}
        autoPlay
        playsInline
        muted
        aria-label="Your camera"
        className="aspect-video w-full -scale-x-100 rounded-lg bg-black object-cover"
      />
      <p className="flex items-center gap-2 font-medium text-ok">
        <CircleCheck className="size-4 shrink-0" aria-hidden /> Camera is working
      </p>
      <div className="grid gap-1.5">
        <p
          className={
            heard ? "flex items-center gap-2 font-medium text-ok" : "flex items-center gap-2"
          }
        >
          {heard ? (
            <CircleCheck className="size-4 shrink-0" aria-hidden />
          ) : (
            <Mic className="size-4 shrink-0" aria-hidden />
          )}
          {heard ? "Microphone is working" : "Say something: the bar should move"}
        </p>
        <div
          role="meter"
          aria-label="Microphone level"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={level}
          className="h-2 overflow-hidden rounded-full bg-muted"
        >
          <div className="h-full rounded-full bg-ok" style={{ width: `${level}%` }} />
        </div>
      </div>
    </div>
  );
}
