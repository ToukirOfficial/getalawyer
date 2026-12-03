import type { DocumentStatus, FirmStatus, LawyerStatus } from "@gal/shared";
import { cn } from "@/lib/utils";

const STYLES = {
  good: "bg-ok-soft text-ok",
  waiting: "bg-warn-soft text-warn",
  bad: "bg-destructive/10 text-destructive",
  quiet: "bg-muted text-muted-foreground",
} as const;

const FIRM: Record<FirmStatus, [string, keyof typeof STYLES]> = {
  draft: ["Setting up", "quiet"],
  pending: ["Waiting for approval", "waiting"],
  approved: ["Approved", "good"],
  rejected: ["Not approved", "bad"],
  suspended: ["Suspended", "bad"],
};

const LAWYER: Record<LawyerStatus, [string, keyof typeof STYLES]> = {
  pending: ["Waiting for check", "waiting"],
  approved: ["Approved", "good"],
  rejected: ["Not approved", "bad"],
  suspended: ["Suspended", "bad"],
};

const DOCUMENT: Record<DocumentStatus, [string, keyof typeof STYLES]> = {
  pending: ["Waiting for check", "waiting"],
  approved: ["Accepted", "good"],
  rejected: ["Not accepted", "bad"],
  expired: ["Expired", "bad"],
};

export function Pill({ label, tone }: { label: string; tone: keyof typeof STYLES }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium whitespace-nowrap",
        STYLES[tone],
      )}
    >
      {label}
    </span>
  );
}

export const FirmStatusBadge = ({ status }: { status: FirmStatus }) => (
  <Pill label={FIRM[status][0]} tone={FIRM[status][1]} />
);
export const LawyerStatusBadge = ({ status }: { status: LawyerStatus }) => (
  <Pill label={LAWYER[status][0]} tone={LAWYER[status][1]} />
);
export const DocumentStatusBadge = ({ status }: { status: DocumentStatus }) => (
  <Pill label={DOCUMENT[status][0]} tone={DOCUMENT[status][1]} />
);
export const DoneBadge = ({ done }: { done: boolean }) => (
  <Pill label={done ? "Done" : "To do"} tone={done ? "good" : "quiet"} />
);
