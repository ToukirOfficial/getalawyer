import Link from "next/link";
import { REGULATOR_SHORT } from "@gal/shared";
import { ChevronRight } from "lucide-react";
import type { AdminFirmRowDto, AdminLawyerRowDto } from "@gal/shared";
import { formatDate } from "@/lib/format";
import { FirmStatusBadge, LawyerStatusBadge } from "./status-badge";

const rowClass =
  "flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none";

export function FirmRowLink({ firm }: { firm: AdminFirmRowDto }) {
  return (
    <li>
      <Link href={`/admin/firms/${firm.id}`} className={rowClass}>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2 font-medium">
            <span className="truncate">{firm.name}</span>
            <FirmStatusBadge status={firm.status} />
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
  return (
    <li>
      <Link href={`/admin/lawyers/${lawyer.id}`} className={rowClass}>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2 font-medium">
            <span className="truncate">{lawyer.name}</span>
            <LawyerStatusBadge status={lawyer.status} />
          </span>
          <span className="block truncate text-sm text-muted-foreground">
            {lawyer.firm.name} · {lawyer.regulator.toUpperCase()} {lawyer.regulatorNumber}
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
    </li>
  );
}
