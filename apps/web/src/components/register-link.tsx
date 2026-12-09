import { BadgeCheck, ExternalLink } from "lucide-react";
import {
  IAA_CATEGORY_LABELS,
  REGULATOR_SHORT,
  type RegisterDto,
  type Regulator,
} from "@gal/shared";
import { cn } from "@/lib/utils";

/** "SRA", or "IAA level 2" for an IAA firm or adviser (C-05). */
export function regulatorName(regulator: Regulator, iaaLevel: number | null): string {
  return regulator === "iaa" && iaaLevel ? `IAA level ${iaaLevel}` : REGULATOR_SHORT[regulator];
}

/** The regulator badge with a link to the public register (S-22). */
export function RegisterLink({
  register,
  className,
}: {
  register: RegisterDto;
  className?: string;
}) {
  const name = regulatorName(register.regulator, register.iaaLevel);
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-x-2 gap-y-1", className)}>
      <a
        href={register.url}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-6 items-center gap-1.5 font-medium text-ok underline-offset-4 hover:underline"
      >
        <BadgeCheck className="size-4 shrink-0" aria-hidden />
        Regulated by the {name} · No. {register.number}
        <ExternalLink className="size-3.5 shrink-0" aria-hidden />
        <span className="sr-only">
          (opens the {REGULATOR_SHORT[register.regulator]} register in a new tab)
        </span>
      </a>
      {register.iaaCategories.length > 0 ? (
        <span className="text-muted-foreground">
          {register.iaaCategories.map((c) => IAA_CATEGORY_LABELS[c]).join(" and ")}
        </span>
      ) : null}
      {!register.direct ? (
        <span className="text-xs text-muted-foreground">
          Search the register for number {register.number}
        </span>
      ) : null}
    </span>
  );
}
