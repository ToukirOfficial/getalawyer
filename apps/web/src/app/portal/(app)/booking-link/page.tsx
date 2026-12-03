"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import type { BookingLinkDto } from "@gal/shared";
import { useApi } from "@/lib/use-api";
import { PageHeader, useMe } from "@/components/app-shell";
import { ErrorState, LoadingBlock } from "@/components/states";
import { Button, buttonVariants } from "@/components/ui/button";

function CopyBox({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setFailed(false);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setFailed(true);
    }
  }
  return (
    <div className="grid gap-2">
      <p className="text-sm font-medium">{label}</p>
      <div className="flex flex-wrap items-start gap-2">
        <code
          className={
            mono
              ? "min-w-0 flex-1 basis-64 rounded-lg border bg-muted/50 px-3 py-2.5 text-sm break-all"
              : "min-w-0 flex-1 basis-64 rounded-lg border bg-muted/50 px-3 py-2.5 font-sans text-base break-all"
          }
        >
          {value}
        </code>
        <Button variant="outline" size="touch" onClick={copy}>
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <p role="status" className="text-sm text-muted-foreground">
        {failed ? "Could not copy. Select the text and copy it by hand." : ""}
      </p>
    </div>
  );
}

/** P-15: the firm's own link and widget. Bookings through them are the firm's own clients. */
export default function BookingLinkPage() {
  const me = useMe();
  const link = useApi<BookingLinkDto>("/portal/booking-link");
  if (link.error) return <ErrorState error={link.error} onRetry={link.reload} />;
  if (!link.data) return <LoadingBlock rows={4} />;

  return (
    <>
      <PageHeader title="Booking link">
        Send your own clients here. These bookings carry no new-client fee, only the small
        processing fee on paid ones.
      </PageHeader>
      <div className="grid max-w-3xl gap-6">
        {me.firm?.status !== "approved" ? (
          <p className="rounded-lg border border-warn/40 bg-warn-soft px-3 py-2.5 text-sm">
            The link starts working when your firm is approved.
          </p>
        ) : null}
        <section className="grid gap-4 rounded-xl border bg-card p-5">
          <CopyBox label="Your booking link" value={link.data.url} />
          <a
            href={link.data.url}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: "ghost", className: "-mt-2 h-10 w-fit px-2.5" })}
          >
            Open the booking page <ExternalLink aria-hidden />
          </a>
        </section>
        <section className="grid gap-3 rounded-xl border bg-card p-5">
          <CopyBox label="Button for your website" value={link.data.widget} mono />
          <p className="-mt-2 text-sm text-muted-foreground">
            Paste this where the button should appear. It adds a “Book online” button that opens
            your booking page. To change the words, add{" "}
            <code className="rounded bg-muted px-1">data-label=&quot;Book a call&quot;</code>.
          </p>
        </section>
      </div>
    </>
  );
}
