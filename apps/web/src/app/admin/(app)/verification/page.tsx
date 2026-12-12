"use client";

import { useState } from "react";
import { CHECKERS, type Role, type VerificationQueueDto } from "@gal/shared";
import { api } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { type AdminAction, ActionDialog } from "@/components/action-dialog";
import { FirmRowLink, LawyerRowLink, NeedsAnother } from "@/components/admin-rows";
import { PageHeader, useMe } from "@/components/app-shell";
import { DocumentRow } from "@/components/documents";
import { EmptyState, ErrorState, LoadingBlock } from "@/components/states";
import { Button } from "@/components/ui/button";

function Group({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: React.ReactNode;
}) {
  if (count === 0) return null;
  return (
    <section>
      <h2 className="mb-2 text-sm font-medium text-muted-foreground">
        {title} ({count})
      </h2>
      <ul className="divide-y rounded-xl border bg-card">{children}</ul>
    </section>
  );
}

export default function VerificationPage() {
  const me = useMe();
  const queue = useApi<VerificationQueueDto>("/admin/verification");
  const [action, setAction] = useState<AdminAction>();
  const canDecide = (CHECKERS as readonly Role[]).includes(me.role);
  const linkedId = me.staff?.linkedFirm?.id;
  const data = queue.data;

  return (
    <>
      <PageHeader title="Verification queue">
        Firms, lawyers and new documents waiting for a check. Open one to see the register details.
      </PageHeader>
      {queue.error ? (
        <ErrorState error={queue.error} onRetry={queue.reload} />
      ) : !data ? (
        <LoadingBlock />
      ) : data.firms.length + data.lawyers.length + data.documents.length === 0 ? (
        <EmptyState title="Nothing is waiting">
          New firms appear here when their owner sends them for review.
        </EmptyState>
      ) : (
        <div className="grid grid-cols-1 gap-8">
          <Group title="Firms" count={data.firms.length}>
            {data.firms.map((firm) => (
              <FirmRowLink key={firm.id} firm={firm} />
            ))}
          </Group>
          <Group title="Lawyers" count={data.lawyers.length}>
            {data.lawyers.map((lawyer) => (
              <LawyerRowLink key={lawyer.id} lawyer={lawyer} />
            ))}
          </Group>
          <Group title="New documents" count={data.documents.length}>
            {data.documents.map((document) => (
              <DocumentRow key={document.id} document={document}>
                {document.firm.id === linkedId ? (
                  <NeedsAnother />
                ) : canDecide ? (
                  <>
                    <Button
                      variant="outline"
                      className="h-11"
                      onClick={() =>
                        setAction({
                          title: "Reject this document?",
                          description: `${document.firm.name} is emailed the reason and asked for a new one.`,
                          confirmLabel: "Reject",
                          destructive: true,
                          reason: true,
                          done: "Document rejected.",
                          run: ({ reason }) =>
                            api(`/admin/documents/${document.id}/reject`, {
                              method: "POST",
                              json: { reason },
                            }),
                        })
                      }
                    >
                      Reject
                    </Button>
                    <Button
                      className="h-11"
                      onClick={() =>
                        setAction({
                          title: "Accept this document?",
                          description: `From ${document.firm.name}. Open the file and check the name and the expiry date first.`,
                          confirmLabel: "Accept",
                          done: "Document accepted.",
                          run: () =>
                            api(`/admin/documents/${document.id}/approve`, { method: "POST" }),
                        })
                      }
                    >
                      Accept
                    </Button>
                  </>
                ) : null}
              </DocumentRow>
            ))}
          </Group>
        </div>
      )}
      <ActionDialog action={action} onClose={() => setAction(undefined)} onDone={queue.reload} />
    </>
  );
}
