import type { DisputeRowDto } from "@gal/shared";
import { formatDateTime } from "@/lib/format";
import { Pill } from "./status-badge";

function left(until: string, now: number): string {
  const minutes = Math.round((new Date(until).getTime() - now) / 60_000);
  const size = Math.abs(minutes);
  const text =
    size < 90
      ? `${size} min`
      : size < 48 * 60
        ? `${Math.round(size / 60)} h`
        : `${Math.round(size / 1440)} days`;
  return minutes < 0 ? `${text} late` : `${text} left`;
}

/** PRD 5.9: answer within 24 hours, settle within five working days. */
export function DisputeTimers({ dispute, now }: { dispute: DisputeRowDto; now: number }) {
  if (dispute.resolvedAt) {
    return <Pill label={`Resolved ${formatDateTime(dispute.resolvedAt)}`} tone="quiet" />;
  }
  const answerLate = new Date(dispute.acknowledgeBy).getTime() < now;
  const settleLate = new Date(dispute.resolveBy).getTime() < now;
  return (
    <span className="flex flex-wrap gap-1.5">
      {dispute.acknowledgedAt ? (
        <Pill label="Answered" tone="good" />
      ) : (
        <Pill
          label={`Answer: ${left(dispute.acknowledgeBy, now)}`}
          tone={answerLate ? "bad" : "waiting"}
        />
      )}
      <Pill label={`Settle: ${left(dispute.resolveBy, now)}`} tone={settleLate ? "bad" : "quiet"} />
    </span>
  );
}
