/** The role a signed-in person acts with. Firm roles come from FirmMember, platform roles from User. */
export const ROLES = ["owner", "firm_admin", "lawyer", "platform_admin", "support"] as const;
export type Role = (typeof ROLES)[number];

export const FIRM_ROLES = ["owner", "firm_admin", "lawyer"] as const satisfies readonly Role[];
export const PLATFORM_ROLES = ["platform_admin", "support"] as const satisfies readonly Role[];
/** Owner and front desk: they manage the firm. */
export const FIRM_MANAGERS = ["owner", "firm_admin"] as const satisfies readonly Role[];

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  firm_admin: "Firm admin",
  lawyer: "Lawyer",
  platform_admin: "Platform admin",
  support: "Platform support",
};

export const FIRM_STATUSES = ["draft", "pending", "approved", "rejected", "suspended"] as const;
export type FirmStatus = (typeof FIRM_STATUSES)[number];

export const LAWYER_STATUSES = ["pending", "approved", "rejected", "suspended"] as const;
export type LawyerStatus = (typeof LAWYER_STATUSES)[number];

export const REGULATORS = ["sra", "bsb", "cilex"] as const;
export type Regulator = (typeof REGULATORS)[number];
export const REGULATOR_LABELS: Record<Regulator, string> = {
  sra: "Solicitors Regulation Authority (SRA)",
  bsb: "Bar Standards Board (BSB)",
  cilex: "CILEx Regulation",
};

/** Languages a firm or lawyer can offer. A fixed list keeps the directory filter clean. */
export const LANGUAGES = [
  "English",
  "Welsh",
  "Arabic",
  "Bengali",
  "Cantonese",
  "French",
  "Gujarati",
  "Hindi",
  "Italian",
  "Mandarin",
  "Polish",
  "Portuguese",
  "Punjabi",
  "Romanian",
  "Somali",
  "Spanish",
  "Tamil",
  "Turkish",
  "Urdu",
] as const;
export type Language = (typeof LANGUAGES)[number];

export const DOCUMENT_TYPES = ["insurance", "practising_certificate"] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];
export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  insurance: "Professional indemnity insurance",
  practising_certificate: "Practising certificate",
};

export const DOCUMENT_STATUSES = ["pending", "approved", "rejected", "expired"] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

/** Legal documents. Each has numbered versions; the newest is the one in force. */
export const LEGAL_KEYS = ["terms", "privacy", "dpa", "firm_terms"] as const;
export type LegalKey = (typeof LEGAL_KEYS)[number];
export const LEGAL_LABELS: Record<LegalKey, string> = {
  terms: "Terms of use",
  privacy: "Privacy policy",
  dpa: "Data Processing Agreement",
  firm_terms: "Firm terms",
};
/** What a firm's owner must have accepted, in its newest version. */
export const FIRM_LEGAL_KEYS = ["firm_terms", "dpa"] as const satisfies readonly LegalKey[];

export const ONBOARDING_STEPS = [
  "profile",
  "offices",
  "insurance",
  "legal",
  "card",
  "payouts",
] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export const TOO_MANY_TRIES = "Too many tries. Please wait a minute and try again.";
export const MAX_UPLOAD_MB = 10;
