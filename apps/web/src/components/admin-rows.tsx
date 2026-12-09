import Link from "next/link";
import { REGULATOR_SHORT } from "@gal/shared";
import { ChevronRight } from "lucide-react";
import type { AdminFirmRowDto, AdminLawyerRowDto } from "@gal/shared";
import { formatDate } from "@/lib/format";
import { useMe } from "./app-shell";
import { FirmStatusBadge, LawyerStatusBadge, Pill } from "./status-badge";

/** True when this firm is the signed-in staff member's linked firm (PRD 5.13). */
export function useLinked(firmId: string): boolean {
  return useMe().staff?.linkedFirm?.id === firmId;
}

/** Shown in place of the action buttons on the staff member's linked firm. */
export function LinkedNotice() {
  return (
    <p
      role="status"
      className="mb-6 rounded-xl border border-warn/40 bg-warn-soft px-4 py-3 text-sm"
    >
      This is your linked firm, so you cannot check or act on it. Another member of staff must do
      it.
    </p>
  );
}

export const NeedsAnother = () => <Pill label="Needs another verifier" tone="waiting" />;

const rowClass =
  "flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none";

export function FirmRowLink({ firm }: { firm: AdminFirmRowDto }) {
  const linked = useLinked(firm.id);
  return (
    <li>
      <Link href={`/admin/firms/${firm.id}`} className={rowClass}>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2 font-medium">
            <span className="truncate">{firm.name}</span>
            <FirmStatusBadge status={firm.status} />
            {linked ? <NeedsAnother /> : null}
          </span>
          <span className="block truncate text-sm text-muted-foreground">
            {REGULATOR_SHORT[firm.regulator]} {firm.regulatorNumber}
            {firm.accountType === "individual" ? " · individual" : ""}
            {firm.town ? ` · ${firm.town}` : ""} · {firm.lawyers}{" "}
            {firm.lawyers === 1 ? "lawyer" : "lawyers"} ·{" "}
            {firm.submittedAt
              ? `sent ${formatDate(firm.submittedAt)}`
              : `joined ${formatDate(firm.createdAt)}`}
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
    </li>
  );
}

export function LawyerRowLink({ lawyer }: { lawyer: AdminLawyerRowDto }) {
  const linked = useLinked(lawyer.firm.id);
  return (
    <li>
      <Link href={`/admin/lawyers/${lawyer.id}`} className={rowClass}>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2 font-medium">
            <span className="truncate">{lawyer.name}</span>
            <LawyerStatusBadge status={lawyer.status} />
            {linked ? <NeedsAnother /> : null}
          </span>
          <span className="block truncate text-sm text-muted-foreground">
            {lawyer.firm.name} · {REGULATOR_SHORT[lawyer.regulator]} {lawyer.regulatorNumber}
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
    </li>
  );
}
