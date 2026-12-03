import Link from "next/link";
import { Scale } from "lucide-react";
import { cn } from "@/lib/utils";

export function Brand({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <Link
      href={href}
      className={cn("inline-flex items-center gap-2 font-semibold tracking-tight", className)}
    >
      <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
        <Scale className="size-4.5" aria-hidden />
      </span>
      Get A Lawyer
    </Link>
  );
}

/** PRD 5.11: on every page. */
export function SafetyNote({ className }: { className?: string }) {
  return (
    <p className={cn("text-sm text-muted-foreground", className)}>
      If you or someone else is in immediate danger, call{" "}
      <strong className="text-foreground">999</strong>.
    </p>
  );
}
