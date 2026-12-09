import type { Metadata } from "next";
import { BrowserWarning, DeviceCheck } from "@/components/device-check";

export const metadata: Metadata = {
  title: "Test your camera and microphone",
  description: "Check that your camera and microphone work before a video call with a lawyer.",
};

export default function DeviceCheckPage() {
  return (
    <div className="mx-auto grid max-w-xl gap-5 py-8 sm:py-12">
      <header className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Test your camera and microphone</h1>
        <p className="text-muted-foreground">
          Do this before a video call, on the phone or computer you will use. It takes a minute and
          nothing is recorded or sent anywhere.
        </p>
      </header>
      <BrowserWarning />
      <DeviceCheck />
      <p className="text-sm text-muted-foreground">
        Video calls work in the latest Safari on iPhone and iPad, and Chrome on Android and
        computers. A quiet room and headphones help.
      </p>
    </div>
  );
}
