/** The role a signed-in person acts with. Firm roles come from FirmMember, platform roles from User. */
export const ROLES = [
  "owner",
  "firm_admin",
  "lawyer",
  "platform_admin",
  "support",
  "platform_verifier",
] as const;
export type Role = (typeof ROLES)[number];

export const FIRM_ROLES = ["owner", "firm_admin", "lawyer"] as const satisfies readonly Role[];
/** Staff who see the whole admin panel. A verifier is left out on purpose (PRD 5.13). */
export const PLATFORM_ROLES = ["platform_admin", "support"] as const satisfies readonly Role[];
/** Everyone who logs in to the admin panel. */
export const STAFF_ROLES = [
  "platform_admin",
  "support",
  "platform_verifier",
] as const satisfies readonly Role[];
/** Staff who see verification data: firm and lawyer profiles, register numbers, documents. */
export const CHECK_READERS = STAFF_ROLES;
/** Staff who tick checks, approve, reject, re-check and suspend (PRD 5.10). */
export const CHECKERS = ["platform_admin", "platform_verifier"] as const satisfies readonly Role[];
/** Owner and front desk: they manage the firm. */
export const FIRM_MANAGERS = ["owner", "firm_admin"] as const satisfies readonly Role[];

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  firm_admin: "Firm admin",
  lawyer: "Lawyer",
  platform_admin: "Platform admin",
  support: "Platform support",
  platform_verifier: "Verifier",
};

export const FIRM_STATUSES = ["draft", "pending", "approved", "rejected", "suspended"] as const;
export type FirmStatus = (typeof FIRM_STATUSES)[number];

export const LAWYER_STATUSES = ["pending", "approved", "rejected", "suspended"] as const;
export type LawyerStatus = (typeof LAWYER_STATUSES)[number];

export const REGULATORS = ["sra", "bsb", "cilex", "iaa"] as const;
export type Regulator = (typeof REGULATORS)[number];
export const REGULATOR_LABELS: Record<Regulator, string> = {
  sra: "Solicitors Regulation Authority (SRA)",
  bsb: "Bar Standards Board (BSB)",
  cilex: "CILEx Regulation",
  iaa: "Immigration Advice Authority (IAA)",
};
/** Short names for badges. */
export const REGULATOR_SHORT: Record<Regulator, string> = {
  sra: "SRA",
  bsb: "BSB",
  cilex: "CILEx",
  iaa: "IAA",
};

/** PRD 5.10: a firm, or one lawyer on their own (owner and lawyer in one login). */
export const ACCOUNT_TYPES = ["firm", "individual"] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];
/** Who may open each kind of account (PRD 5.10 table). BSB firms are not in the MVP. */
export const FIRM_REGULATORS = ["sra", "cilex", "iaa"] as const satisfies readonly Regulator[];
/** IAA registers organisations, so an IAA adviser joins as a firm. */
export const INDIVIDUAL_REGULATORS = [
  "sra",
  "bsb",
  "cilex",
] as const satisfies readonly Regulator[];

/** PRD 5.10: the four checks before approval. */
export const CHECK_KINDS = ["register", "contact", "identity", "video"] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];
export const CHECK_LABELS: Record<CheckKind, string> = {
  register: "Register check",
  contact: "Contact check",
  identity: "Identity check",
  video: "Video check",
};
export const CHECK_HINTS: Record<CheckKind, string> = {
  register: "Open the register link and tick what you saw.",
  contact:
    "Call or email using the contact details on the register, never the ones the applicant typed.",
  identity: "The name on the Stripe-verified payout account matches the name on the register.",
  video: "Camera on, photo ID held up, and it matches the register name. Nothing is recorded.",
};

export interface CheckItem {
  key: string;
  label: string;
}

/** Check 1 and every re-check: what the verifier ticks for this regulator (PRD 5.10). */
export function registerTicks(
  regulator: Regulator,
  subject: "organisation" | "person",
  individual: boolean,
): CheckItem[] {
  const condition: Record<Regulator, CheckItem | null> = {
    sra:
      subject === "person" && individual
        ? { key: "freelance", label: "Shown as a freelance solicitor" }
        : null,
    bsb: { key: "public_access", label: "Public Access authorised" },
    cilex: { key: "areas", label: "Authorised for the areas of law they offer" },
    iaa:
      subject === "organisation"
        ? { key: "advisers", label: "Each adviser is named at their level" }
        : { key: "level", label: "Named at the IAA level and categories shown" },
  };
  const extra = condition[regulator];
  return [
    { key: "name", label: "The name matches the register" },
    {
      key: "active",
      label:
        regulator === "iaa"
          ? "Registered with the IAA"
          : subject === "organisation"
            ? "Authorised on the register"
            : "Practising on the register",
    },
    ...(extra ? [extra] : []),
    { key: "clear", label: "No current suspension or disciplinary bar" },
  ];
}

/** The checks a firm or individual account needs. A firm's lawyers need register and contact. */
export function checksNeeded(accountType: AccountType): CheckKind[] {
  return accountType === "individual"
    ? ["register", "contact", "identity", "video"]
    : ["register", "contact", "identity"];
}
export const LAWYER_CHECKS = ["register", "contact"] as const satisfies readonly CheckKind[];

/** Re-checks are for these regulators; the SRA is checked every night instead. */
export const RECHECK_REGULATORS = ["bsb", "cilex", "iaa"] as const satisfies readonly Regulator[];
/** A re-check still open this long after its due date shows red on the dashboard. */
export const RECHECK_OVERDUE_DAYS = 14;

/** Video checks last this long, from a verifier's weekly hours. */
export const VIDEO_CHECK_MINUTES = 15;
export const VIDEO_CHECK_STATUSES = ["booked", "done", "cancelled"] as const;
export type VideoCheckStatus = (typeof VIDEO_CHECK_STATUSES)[number];

export const IAA_LEVELS = [1, 2, 3] as const;
export type IaaLevel = (typeof IAA_LEVELS)[number];
export const IAA_CATEGORIES = ["immigration", "asylum_protection"] as const;
export type IaaCategory = (typeof IAA_CATEGORIES)[number];
export const IAA_CATEGORY_LABELS: Record<IaaCategory, string> = {
  immigration: "Immigration",
  asylum_protection: "Asylum and protection",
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
export const LEGAL_KEYS = [
  "terms",
  "privacy",
  "cookies",
  "complaints",
  "fees",
  "dpa",
  "firm_terms",
  /** Platform verifiers: confidentiality and conflict declaration (A-25). */
  "verifier_declaration",
] as const;
export type LegalKey = (typeof LEGAL_KEYS)[number];
export const LEGAL_LABELS: Record<LegalKey, string> = {
  terms: "Terms of use",
  privacy: "Privacy policy",
  cookies: "Cookies",
  complaints: "Complaints",
  fees: "How fees work",
  dpa: "Data Processing Agreement",
  firm_terms: "Firm terms",
  verifier_declaration: "Verifier declaration",
};
/** What a firm's owner must have accepted, in its newest version. */
export const FIRM_LEGAL_KEYS = ["firm_terms", "dpa"] as const satisfies readonly LegalKey[];

export const ONBOARDING_STEPS = [
  /** Individual accounts only (photo, areas, certificate); always done for a firm. */
  "lawyer",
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

export const SERVICE_MODES = ["video", "phone", "in_person"] as const;
export type ServiceMode = (typeof SERVICE_MODES)[number];
export const SERVICE_MODE_LABELS: Record<ServiceMode, string> = {
  video: "Video call",
  phone: "Phone call",
  in_person: "In person",
};

export const PRICE_TYPES = ["paid", "free", "deposit"] as const;
export type PriceType = (typeof PRICE_TYPES)[number];

/** Talk-now blocks a firm can sell (PRD 5.2). */
export const TALK_NOW_MINUTES = [15, 30, 60] as const;
export type TalkNowMinutes = (typeof TALK_NOW_MINUTES)[number];
/** PRD 5.4: the lawyer has this long to answer, then both have this long to join. */
export const TALK_NOW_ACCEPT_SECONDS = 60;
export const TALK_NOW_JOIN_MINUTES = 3;
/** PRD 5.3: this long with the app closed sets a lawyer offline. */
export const PRESENCE_IDLE_MINUTES = 15;
export const PRESENCE_STATUSES = ["online", "busy", "offline"] as const;
export type PresenceStatus = (typeof PRESENCE_STATUSES)[number];

export const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

/** Distances a visitor can search within. */
export const SEARCH_MILES = [5, 10, 25, 50] as const;

/** Platform settings an admin can change, with the PRD's defaults (section 14). */
export const SETTINGS = {
  feePercent: { label: "New-client fee", unit: "%", default: 20, min: 0, max: 50 },
  feeMinimumPence: {
    label: "New-client fee, minimum",
    unit: "£",
    default: 2500,
    min: 0,
    max: 100_000,
  },
  processingFeePence: {
    label: "Processing fee on firm-link bookings",
    unit: "£",
    default: 100,
    min: 0,
    max: 10_000,
  },
  priceMinPence: {
    label: "Lowest price a firm can set",
    unit: "£",
    default: 0,
    min: 0,
    max: 100_000,
  },
  priceMaxPence: {
    label: "Highest price a firm can set",
    unit: "£",
    default: 50_000,
    min: 100,
    max: 1_000_000,
  },
  acceptSeconds: {
    label: "Time a lawyer has to accept a talk-now request",
    unit: "seconds",
    default: 60,
    min: 20,
    max: 300,
  },
  joinMinutes: {
    label: "Time both sides have to join a talk-now call",
    unit: "minutes",
    default: 3,
    min: 1,
    max: 15,
  },
  noShowMinutes: {
    label: "Video appointment: wait before a no-show",
    unit: "minutes",
    default: 10,
    min: 5,
    max: 30,
  },
  recheckDays: {
    label: "Register re-check for BSB, CILEx and IAA",
    unit: "days",
    default: 90,
    min: 30,
    max: 365,
  },
  outcomeHours: {
    label: "Phone or in-person: marked attended after",
    unit: "hours",
    default: 48,
    min: 1,
    max: 168,
  },
} as const satisfies Record<
  string,
  {
    label: string;
    unit: "%" | "£" | "seconds" | "minutes" | "hours" | "days";
    default: number;
    min: number;
    max: number;
  }
>;
export type SettingKey = keyof typeof SETTINGS;
export const SETTING_KEYS = Object.keys(SETTINGS) as SettingKey[];
export type Settings = Record<SettingKey, number>;

export const BOOKING_STATUSES = [
  "requested",
  "confirmed",
  "in_progress",
  "completed",
  "declined",
  "expired",
  "cancelled",
  "no_show_client",
  "no_show_firm",
  "refunded",
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  requested: "Waiting for the lawyer",
  confirmed: "Confirmed",
  in_progress: "Happening now",
  completed: "Completed",
  declined: "Declined",
  expired: "Not answered",
  cancelled: "Cancelled",
  no_show_client: "Client did not come",
  no_show_firm: "Firm did not come",
  refunded: "Refunded",
};

export const BOOKING_TYPES = ["instant", "scheduled"] as const;
export type BookingType = (typeof BOOKING_TYPES)[number];

export const BOOKING_SOURCES = ["marketplace", "firm_link"] as const;
export type BookingSource = (typeof BOOKING_SOURCES)[number];
export const BOOKING_SOURCE_LABELS: Record<BookingSource, string> = {
  marketplace: "Get A Lawyer",
  firm_link: "Your booking link",
};

export const FEE_TYPES = ["none", "new_client", "processing"] as const;
export type FeeType = (typeof FEE_TYPES)[number];
export const FEE_TYPE_LABELS: Record<FeeType, string> = {
  none: "No fee",
  new_client: "New-client fee",
  processing: "Processing fee",
};

/** pending = decided but not yet earned; earned = the firm kept the money; void = no fee after all. */
export const FEE_STATUSES = ["pending", "earned", "void"] as const;
export type FeeStatus = (typeof FEE_STATUSES)[number];

/** PRD 5.8.9: shown on the last booking step and on the receipt. */
export const FEE_DISCLOSURE =
  "Get A Lawyer is paid a fee by the firm when it gets a new client through this site.";
export const CRISIS_NOTICE = "I understand this service is not for emergencies.";

export const DISPUTE_STATUSES = ["open", "waiting", "resolved"] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];
export const DISPUTE_STATUS_LABELS: Record<DisputeStatus, string> = {
  open: "Open",
  waiting: "Waiting for an answer",
  resolved: "Resolved",
};

/** What the firm can say happened (PRD 5.5.7). */
export const OUTCOMES = ["attended", "client_no_show"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** PRD 5.9: a dispute is answered within a day and settled within five working days. */
export const DISPUTE_ACK_HOURS = 24;
export const DISPUTE_RESOLVE_WORKING_DAYS = 5;

/** "Already my client": how long after booking the firm can ask (PRD 5.8.8). */
export const FEE_APPEAL_DAYS = 14;
export const APPEAL_STATUSES = ["pending", "accepted", "rejected"] as const;
export type AppealStatus = (typeof APPEAL_STATUSES)[number];
export const APPEAL_STATUS_LABELS: Record<AppealStatus, string> = {
  pending: "Waiting",
  accepted: "Accepted",
  rejected: "Rejected",
};

/** A failed invoice charge is tried again this many days after the invoice date (PRD 5.8.7). */
export const INVOICE_RETRY_DAYS = [3, 7] as const;
export const INVOICE_STATUSES = ["due", "paid", "unpaid"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  due: "Due",
  paid: "Paid",
  unpaid: "Unpaid",
};

/** Kinds of message a firm member can switch off (P-30). Approvals, documents, invoices and
 * talk-now requests always come through. */
export const NOTIFICATION_KEYS = ["booking_new", "booking_change", "booking_money"] as const;
export type NotificationKey = (typeof NOTIFICATION_KEYS)[number];
export const NOTIFICATION_LABELS: Record<
  NotificationKey,
  { title: string; detail: string; push: boolean; managersOnly: boolean }
> = {
  booking_new: {
    title: "New and moved bookings",
    detail: "A client books or moves an appointment.",
    push: true,
    managersOnly: false,
  },
  booking_change: {
    title: "Cancellations and no-shows",
    detail: "An appointment is cancelled, or someone did not join the call.",
    push: false,
    managersOnly: false,
  },
  booking_money: {
    title: "Refunds",
    detail: "Get A Lawyer refunds a client on one of your bookings.",
    push: false,
    managersOnly: true,
  },
};

export const CALENDAR_PROVIDERS = ["google", "microsoft"] as const;
export type CalendarProvider = (typeof CALENDAR_PROVIDERS)[number];
export const CALENDAR_PROVIDER_LABELS: Record<CalendarProvider, string> = {
  google: "Google Calendar",
  microsoft: "Outlook",
};

export const DATA_REQUEST_KINDS = ["export", "delete"] as const;
export type DataRequestKind = (typeof DATA_REQUEST_KINDS)[number];
