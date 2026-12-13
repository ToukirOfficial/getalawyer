import { AlertTriangle, Inbox } from "lucide-react";
import type { ApiError } from "@/lib/api";
import { Button } from "./ui/button";
import { Skeleton } from "./ui/skeleton";

export function LoadingBlock({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-[1.25rem] border border-dashed bg-card px-6 py-12 text-center">
      <span className="grid size-11 place-items-center rounded-full bg-muted text-muted-foreground">
        <Inbox className="size-5" aria-hidden />
      </span>
      <p className="mt-1 font-medium">{title}</p>
      {children ? <div className="max-w-sm text-sm text-muted-foreground">{children}</div> : null}
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
}: {
  error: ApiError | undefined;
  onRetry?: () => void;
}) {
  if (!error) return <LoadingBlock rows={3} />;
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm"
    >
      <p className="flex items-center gap-2 font-medium text-destructive">
        <AlertTriangle className="size-4" aria-hidden />
        {error.status === 403
          ? "You do not have access to this"
          : error.status === 404
            ? "This could not be found"
            : "This could not be loaded"}
      </p>
      <p>{error.message}</p>
      {onRetry ? (
        <Button variant="outline" className="h-11" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}
