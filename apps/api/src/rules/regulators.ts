import {
  type AccountType,
  FIRM_REGULATORS,
  INDIVIDUAL_REGULATORS,
  type IaaCategory,
  type Regulator,
  type RegisterDto,
} from "@gal/shared";

/**
 * S-22: the public register page for a regulator and number. Only the SRA has a link per number;
 * the other registers open on their search page and the number is shown beside it to copy
 * (assumption 173, plan question 7).
 */
export function registerLink(
  regulator: Regulator,
  number: string,
  kind: "organisation" | "person",
): { url: string; direct: boolean } {
  const n = encodeURIComponent(number.trim().replace(/^SRA/i, ""));
  switch (regulator) {
    case "sra":
      return {
        url: `https://www.sra.org.uk/consumers/register/${kind}/?sraNumber=${n}`,
        direct: true,
      };
    case "bsb":
      return {
        url: "https://www.barstandardsboard.org.uk/for-the-public/search-a-barristers-record/the-barristers-register.html",
        direct: false,
      };
    case "cilex":
      return { url: "https://crlportal.cilexgroup.org.uk/CRL-Directory", direct: false };
    case "iaa":
      return {
        url: "https://portal.immigrationadviceauthority.gov.uk/s/adviser-register",
        direct: false,
      };
  }
}

/** Whoever gives the advice: a firm (its own regulator) or one lawyer. */
export interface Practitioner {
  regulator: Regulator;
  iaaLevel: number | null;
  iaaCategories: readonly IaaCategory[];
  /** CILEx only: the register shows immigration authorisation (ticked by the verifier). */
  immigrationAuthorised: boolean;
}

export interface AreaFacts {
  immigration: boolean;
  blocked: boolean;
}

export interface ServiceFacts {
  area: AreaFacts;
  requiredIaaLevel: number | null;
  iaaCategory: IaaCategory | null;
}

/** S-23 (PRD 5.10 table): which regulators may open each kind of account. */
export function accountAllowed(regulator: Regulator, accountType: AccountType): boolean {
  const allowed: readonly Regulator[] =
    accountType === "firm" ? FIRM_REGULATORS : INDIVIDUAL_REGULATORS;
  return allowed.includes(regulator);
}

/** May this firm or lawyer list this area of law? IAA: immigration and asylum only. */
export function areaAllowed(who: Practitioner, area: AreaFacts): boolean {
  if (area.blocked) return false;
  if (who.regulator === "iaa") return area.immigration;
  return true;
}

/** May this lawyer deliver this service? Immigration needs the right IAA level and category. */
export function canDeliver(lawyer: Practitioner, service: ServiceFacts): boolean {
  if (!areaAllowed(lawyer, service.area)) return false;
  if (!service.area.immigration) return true;
  switch (lawyer.regulator) {
    case "iaa":
      return (
        lawyer.iaaLevel !== null &&
        service.requiredIaaLevel !== null &&
        lawyer.iaaLevel >= service.requiredIaaLevel &&
        service.iaaCategory !== null &&
        lawyer.iaaCategories.includes(service.iaaCategory)
      );
    case "cilex":
      return lawyer.immigrationAuthorised;
    case "sra":
    case "bsb":
      return true;
  }
}

/**
 * Can this firm create the service? Null when it can, otherwise the reason. An IAA firm's own
 * level and categories cap what it offers.
 */
export function serviceProblem(firm: Practitioner, service: ServiceFacts): string | null {
  if (service.area.blocked) return "This area of law cannot be offered on Get A Lawyer.";
  const hasIaa = service.requiredIaaLevel !== null || service.iaaCategory !== null;
  if (service.area.immigration && (service.requiredIaaLevel === null || !service.iaaCategory)) {
    return "Immigration and asylum services need a required IAA level and category.";
  }
  if (!service.area.immigration && hasIaa) {
    return "Only immigration and asylum services have an IAA level and category.";
  }
  if (!areaAllowed(firm, service.area)) {
    return "IAA-registered firms can offer immigration and asylum services only.";
  }
  if (firm.regulator === "iaa" && service.area.immigration) {
    if (firm.iaaLevel === null || (service.requiredIaaLevel ?? 0) > firm.iaaLevel) {
      return `Your firm is registered at IAA level ${firm.iaaLevel ?? "?"}, so it cannot offer a level ${service.requiredIaaLevel} service.`;
    }
    if (service.iaaCategory && !firm.iaaCategories.includes(service.iaaCategory)) {
      return "Your firm is not registered with the IAA for this category.";
    }
  }
  return null;
}

/**
 * An IAA adviser in an IAA firm: their level and categories must sit within the firm's.
 * Null when fine, otherwise the reason.
 */
export function adviserProblem(firm: Practitioner, lawyer: Practitioner): string | null {
  if (lawyer.regulator !== "iaa") return null;
  if (lawyer.iaaLevel === null || lawyer.iaaCategories.length === 0) {
    return "Enter your IAA level and at least one category.";
  }
  if (firm.regulator !== "iaa") return null;
  if (firm.iaaLevel !== null && lawyer.iaaLevel > firm.iaaLevel) {
    return `The firm is registered at IAA level ${firm.iaaLevel}; an adviser cannot be above it.`;
  }
  if (lawyer.iaaCategories.some((c) => !firm.iaaCategories.includes(c))) {
    return "An adviser's categories must be ones the firm is registered for.";
  }
  return null;
}

/** A regulator entry as the API sends it: the number with its register link. */
export function toRegister(
  entry: {
    regulator: Regulator;
    number: string;
    iaaLevel?: number | null;
    iaaCategories?: readonly IaaCategory[];
  },
  kind: "organisation" | "person",
): RegisterDto {
  return {
    regulator: entry.regulator,
    number: entry.number,
    ...registerLink(entry.regulator, entry.number, kind),
    iaaLevel: entry.iaaLevel ?? null,
    iaaCategories: [...(entry.iaaCategories ?? [])],
  };
}
