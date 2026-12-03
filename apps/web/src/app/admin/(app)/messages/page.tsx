"use client";

import { useState } from "react";
import { Mail, MessageSquare } from "lucide-react";
import type { MessageDto, Page } from "@gal/shared";
import { formatDateTime } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { PageHeader } from "@/components/app-shell";
import { Pager, SearchBox } from "@/components/pager";
import { EmptyState, ErrorState, LoadingBlock } from "@/components/states";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export default function MessagesPage() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<MessageDto>();
  const query = new URLSearchParams({ page: String(page), ...(q ? { q } : {}) });
  const messages = useApi<Page<MessageDto>>(`/admin/messages?${query}`);

  return (
    <>
      <PageHeader
        title="Email and SMS log"
        action={
          <SearchBox
            label="Search by recipient"
            onSearch={(value) => {
              setQ(value);
              setPage(1);
            }}
          />
        }
      >
        Until go-live nothing is really sent: messages are written here and to the server log.
      </PageHeader>
      {messages.error ? (
        <ErrorState error={messages.error} onRetry={messages.reload} />
      ) : !messages.data ? (
        <LoadingBlock />
      ) : messages.data.items.length === 0 ? (
        <EmptyState title={q ? "No messages to that recipient" : "No messages yet"}>
          Sign-ups, invites and password resets write their emails here.
        </EmptyState>
      ) : (
        <>
          <ul className="divide-y rounded-xl border bg-card">
            {messages.data.items.map((message) => (
              <li key={message.id}>
                <button
                  type="button"
                  onClick={() => setOpen(message)}
                  className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                >
                  <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-secondary text-secondary-foreground">
                    {message.channel === "email" ? (
                      <Mail className="size-4" aria-label="Email" />
                    ) : (
                      <MessageSquare className="size-4" aria-label="SMS" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {message.subject ?? message.body.slice(0, 80)}
                    </span>
                    <span className="block truncate text-sm text-muted-foreground">
                      To {message.to}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-xs text-muted-foreground">
                    {formatDateTime(message.at)}
                    <span className="block capitalize">{message.status}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Pager page={messages.data} onPage={setPage} />
        </>
      )}
      <Dialog open={open !== undefined} onOpenChange={(next) => !next && setOpen(undefined)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{open?.subject ?? "SMS"}</DialogTitle>
            <DialogDescription>
              To {open?.to} · {open ? formatDateTime(open.at) : ""}
            </DialogDescription>
          </DialogHeader>
          <pre className="max-h-[60dvh] overflow-auto rounded-lg bg-muted p-3 font-sans text-sm break-words whitespace-pre-wrap">
            {open?.body}
          </pre>
        </DialogContent>
      </Dialog>
    </>
  );
}
