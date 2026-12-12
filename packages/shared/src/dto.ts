import type {
  AppealStatus,
  BookingSource,
  InvoiceStatus,
  BookingStatus,
  BookingType,
  DisputeStatus,
  DocumentStatus,
  DocumentType,
  FeeStatus,
  FeeType,
  FirmStatus,
  LawyerStatus,
  LegalKey,
  OnboardingStep,
  PriceType,
  Regulator,
  IaaCategory,
  AccountType,
  Role,
  ServiceMode,
  Settings,
  TalkNowMinutes,
  PresenceStatus,
  CalendarProvider,
  DataRequestKind,
  NotificationKey,
  CheckItem,
  CheckKind,
  VideoCheckStatus,
} from "./enums.js";

/** A regulator entry and the public register page to check it on (S-22). */
export interface RegisterDto {
  regulator: Regulator;
  number: string;
  url: string;
  /** True when the link opens the entry itself; otherwise the register's search page. */
  direct: boolean;
  iaaLevel: number | null;
  iaaCategories: IaaCategory[];
}

/** What every list endpoint returns. */
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface MeDto {
  id: string;
  name: string;
  email: string;
  role: Role;
  /** Which app this person belongs in. */
  area: "portal" | "admin";
  firm: {
    id: string;
    name: string;
    slug: string;
    status: FirmStatus;
    accountType: AccountType;
    regulator: Regulator;
    /** A newer version of the firm terms or DPA is waiting for the owner. */
    needsLegal: boolean;
  } | null;
  lawyer: { id: string; status: LawyerStatus } | null;
  /** Set while platform staff look at this firm's portal, read-only (A-18). */
  viewing: { staffName: string; endsAt: string } | null;
  /** Platform staff only: their linked firm (PRD 5.13) and whether the declaration waits. */
  staff: { linkedFirm: { id: string; name: string } | null; declarationNeeded: boolean } | null;
}

export interface LoginResponse {
  area: "portal" | "admin";
}

export interface SraLookupDto {
  sraNumber: string;
  name: string;
  authorised: boolean;
}

export interface MemberDto {
  id: string;
  name: string;
  email: string;
  role: Role;
  isYou: boolean;
  lawyer: {
    id: string;
    status: LawyerStatus;
    regulator: Regulator;
    regulatorNumber: string;
    languages: string[];
    areas: string[];
    /** The owner confirmed this person works for the firm (PRD W2 step 3). */
    worksForUsAt: string | null;
  } | null;
  joinedAt: string;
}

export interface InviteDto {
  id: string;
  name: string;
  email: string;
  role: Role;
  expiresAt: string;
  expired: boolean;
}

export interface TeamDto {
  members: MemberDto[];
  invites: InviteDto[];
}

/** What the invited person sees before they accept. */
export interface InvitePreviewDto {
  firmName: string;
  name: string;
  email: string;
  role: Role;
}

export interface AreaDto {
  id: string;
  name: string;
  slug: string;
  crisis: boolean;
  /** Immigration work: IAA advisers may only take these areas. */
  immigration: boolean;
}

export interface AuditLogDto {
  id: string;
  at: string;
  actor: string;
  action: string;
  entity: string;
  entityId: string | null;
  firm: string | null;
  before: unknown;
  after: unknown;
}

export interface MessageDto {
  id: string;
  at: string;
  channel: "email" | "sms";
  to: string;
  subject: string | null;
  body: string;
  status: "logged" | "sent" | "failed";
}

export interface OfficeDto {
  id: string;
  line1: string;
  line2: string | null;
  town: string;
  postcode: string;
}

export interface FirmProfileDto {
  name: string;
  slug: string;
  accountType: AccountType;
  register: RegisterDto;
  status: FirmStatus;
  phone: string;
  about: string | null;
  website: string | null;
  vatNote: string | null;
  languages: string[];
  logoFileId: string | null;
  areaIds: string[];
  offices: OfficeDto[];
  /** Individual accounts: no office, video and phone only. */
  remoteOnly: boolean;
}

export interface OnboardingDto {
  status: FirmStatus;
  /** Which parts are finished. All must be true before the owner can submit. */
  steps: Record<OnboardingStep, boolean>;
  canSubmit: boolean;
  submittedAt: string | null;
  rejectionReason: string | null;
  suspendedReason: string | null;
}

export interface DocumentDto {
  id: string;
  type: DocumentType;
  /** Whose certificate; null for the firm's insurance. */
  lawyer: { id: string; name: string } | null;
  fileId: string;
  fileName: string;
  expiresOn: string;
  /** Whole days until it expires; negative once it has. */
  daysLeft: number;
  status: DocumentStatus;
  rejectionReason: string | null;
  uploadedAt: string;
}

export interface LegalDocumentDto {
  key: LegalKey;
  title: string;
  version: number;
  body: string;
  publishedAt: string;
}

/** A legal document the firm's owner accepts, with what they accepted last. */
export interface FirmLegalDto extends LegalDocumentDto {
  acceptedVersion: number | null;
  acceptedAt: string | null;
  needsAcceptance: boolean;
}

export interface PayoutsDto {
  /** Stripe account exists (set-up started). */
  started: boolean;
  /** Stripe can pay the firm out. */
  ready: boolean;
}

export interface CardDto {
  card: { brand: string; last4: string } | null;
}

export interface CardSetupDto {
  /** Null when Stripe test keys are not set: the form then saves a stand-in test card. */
  clientSecret: string | null;
  publishableKey: string | null;
}

export interface LinkDto {
  url: string;
}

export interface AdminAreaDto extends AreaDto {
  intro: string | null;
  blocked: boolean;
  sortOrder: number;
}

export interface AdminFirmRowDto {
  id: string;
  name: string;
  accountType: AccountType;
  regulator: Regulator;
  regulatorNumber: string;
  status: FirmStatus;
  town: string | null;
  lawyers: number;
  submittedAt: string | null;
  createdAt: string;
}

export interface AdminLawyerRowDto {
  id: string;
  name: string;
  email: string;
  firm: { id: string; name: string; status: FirmStatus };
  status: LawyerStatus;
  regulator: Regulator;
  regulatorNumber: string;
  createdAt: string;
}

export interface AdminLawyerDto extends AdminLawyerRowDto {
  languages: string[];
  areas: string[];
  photoFileId: string | null;
  rejectionReason: string | null;
  /** The regulator's public register, to check the name and number against. */
  register: RegisterDto;
  publicAccess: boolean;
  immigrationAuthorised: boolean;
  /** SRA solicitors: what the SRA register said (PRD 5.10 check 1). Null for the others. */
  sraLookup: {
    found: boolean;
    name: string | null;
    practising: boolean;
    freelance: boolean;
    checkedAt: string;
  } | null;
  worksForUsAt: string | null;
  /** Null for an individual account's lawyer: the account's own checks cover them. */
  checklist: ChecklistDto | null;
  recheckDueOn: string | null;
  documents: DocumentDto[];
}

/** One check that was ticked, by whom and when. */
export interface CheckDto {
  kind: CheckKind;
  items: string[];
  by: string | null;
  at: string;
}

/** PRD 5.10: what a firm or lawyer needs before approval, and what is done. */
export interface ChecklistDto {
  needed: CheckKind[];
  done: CheckDto[];
  /** What the register check asks the verifier to tick. */
  registerTicks: CheckItem[];
}

export interface VideoCheckDto {
  id: string;
  firm: { id: string; name: string };
  verifierName: string;
  startsAt: string;
  endsAt: string;
  status: VideoCheckStatus;
  /** One change of time is allowed. */
  canReschedule: boolean;
}

/** The individual's own video check page (P-40). */
export interface PortalVideoCheckDto {
  current: VideoCheckDto | null;
  /** Free times in the next two weeks. Empty when nothing can be booked. */
  slots: { start: string; end: string }[];
  /** Why nothing can be booked now, if so. */
  reason: string | null;
}

/** A 90-day register re-check (PRD W11). */
export interface RecheckDto {
  id: string;
  dueOn: string;
  /** Open for 14 days past its due date. */
  overdue: boolean;
  firm: { id: string; name: string };
  lawyer: { id: string; name: string } | null;
  register: RegisterDto;
  registerTicks: CheckItem[];
}

export interface AdminFirmDto {
  id: string;
  name: string;
  slug: string;
  accountType: AccountType;
  register: RegisterDto;
  status: FirmStatus;
  phone: string;
  about: string | null;
  website: string | null;
  vatNote: string | null;
  languages: string[];
  logoFileId: string | null;
  areas: string[];
  offices: OfficeDto[];
  rejectionReason: string | null;
  suspendedReason: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  createdAt: string;
  checklist: ChecklistDto;
  /** Check 3: the register name beside the Stripe-verified payout name. */
  identity: { registerName: string | null; payoutName: string | null };
  videoCheck: VideoCheckDto | null;
  recheckDueOn: string | null;
  /** SRA firms: what the SRA register said at the last look-up. Null for the other regulators. */
  sra: {
    name: string;
    authorised: boolean;
    checkedAt: string;
    offices: { address: string; postcode: string; phone: string; email: string }[];
  } | null;
  steps: Record<OnboardingStep, boolean>;
  members: { id: string; name: string; email: string; role: Role; removed: boolean }[];
  lawyers: AdminLawyerRowDto[];
  documents: DocumentDto[];
}

/** A-23: one member of platform staff. */
export interface StaffDto {
  id: string;
  name: string;
  email: string;
  role: Role;
  linkedFirm: { id: string; name: string } | null;
  isYou: boolean;
  createdAt: string;
}

export interface VerificationQueueDto {
  firms: AdminFirmRowDto[];
  lawyers: AdminLawyerRowDto[];
  /** New documents from firms and lawyers that are already approved. */
  documents: (DocumentDto & { firm: { id: string; name: string } })[];
}

export interface ServiceDto {
  id: string;
  name: string;
  area: { id: string; name: string };
  description: string;
  durationMinutes: number;
  modes: ServiceMode[];
  priceType: PriceType;
  pricePence: number;
  depositPence: number | null;
  lawyerIds: string[];
  included: string;
  notIncluded: string | null;
  keyStages: string | null;
  timescale: string | null;
  vatNote: string | null;
  requiredIaaLevel: number | null;
  iaaCategory: IaaCategory | null;
  hidden: boolean;
}

export interface FirmLawyerDto {
  id: string;
  name: string;
  status: LawyerStatus;
}

/** A lawyer on the services screen, with what they may deliver (PRD 5.10). */
export interface ServiceLawyerDto extends FirmLawyerDto {
  regulator: Regulator;
  iaaLevel: number | null;
  iaaCategories: IaaCategory[];
  immigrationAuthorised: boolean;
}

/** Everything the services screen needs in one answer. */
export interface ServicesDto {
  services: ServiceDto[];
  lawyers: ServiceLawyerDto[];
  /** The firm's own areas of law. */
  areas: { id: string; name: string; immigration: boolean }[];
  limits: { minPence: number; maxPence: number };
  /** The firm's regulator; an IAA firm's level and categories cap its services. */
  firm: { regulator: Regulator; iaaLevel: number | null; iaaCategories: IaaCategory[] };
}

export interface TalkNowPriceDto {
  minutes: TalkNowMinutes;
  enabled: boolean;
  pricePence: number;
}

export interface TalkNowPricesDto {
  prices: TalkNowPriceDto[];
  limits: { minPence: number; maxPence: number };
}

export interface BookingSettingsDto {
  cutoffHours: number;
  bufferMinutes: number;
  windowDays: number;
  minNoticeHours: number;
}

export interface AvailabilityDto {
  lawyer: FirmLawyerDto;
  /** UK time, "HH:MM". Weekday 0 = Monday. */
  hours: { weekday: number; start: string; end: string }[];
  timeOff: { id: string; from: string; to: string; note: string | null }[];
}

export type SettingsDto = Settings;

/** What a visitor sees of a firm in a list (C-04). */
export interface FirmCardDto {
  slug: string;
  name: string;
  /** Regulator badge (C-05): SRA, BSB, CILEx or IAA with its level. */
  regulator: Regulator;
  iaaLevel: number | null;
  /** One lawyer on their own: the firm page is their profile too (P-39). */
  individual: boolean;
  logoFileId: string | null;
  /** Up to three of the firm's listed lawyers, for their photos on the card. */
  team: { name: string; photoFileId: string | null }[];
  areas: string[];
  languages: string[];
  town: string | null;
  /** Average of the firm's reviews, 1–5. Null until it has one. */
  rating: number | null;
  reviews: number;
  /** The lowest price a client can pay this firm. Null if it sells nothing yet. */
  fromPence: number | null;
  /** How many of its lawyers are online now. */
  online: number;
  /** The next free appointment, when nobody is online. */
  nextAvailable: string | null;
  /** Up to four next free appointment times for its shortest service, soonest first. */
  nextSlots: string[];
  miles: number | null;
}

export interface LawyerCardDto {
  id: string;
  name: string;
  photoFileId: string | null;
  firm: { slug: string; name: string };
  /** An individual lawyer's account: the firm page is their profile (C-05, C-07). */
  individual: boolean;
  regulator: Regulator;
  iaaLevel: number | null;
  areas: string[];
  languages: string[];
  online: boolean;
}

export interface PublicAreaDto {
  name: string;
  slug: string;
  intro: string | null;
  crisis: boolean;
}

export interface HomeDto {
  onlineLawyers: number;
  firms: number;
  areas: PublicAreaDto[];
}

export interface DirectoryDto {
  /** Lawyers who can take a call right now, shown first. */
  onlineLawyers: LawyerCardDto[];
  firms: FirmCardDto[];
  total: number;
  page: number;
  pageSize: number;
  /** What "near" was understood as. Null if no place was given or it was not found. */
  place: string | null;
  placeNotFound: boolean;
}

export interface PublicServiceDto {
  id: string;
  name: string;
  area: string;
  description: string;
  durationMinutes: number;
  modes: ServiceMode[];
  priceType: PriceType;
  pricePence: number;
  depositPence: number | null;
  included: string;
  notIncluded: string | null;
  keyStages: string | null;
  timescale: string | null;
  vatNote: string | null;
  lawyerIds: string[];
  /** The area of law is a crisis area: the client ticks "not for emergencies" (PRD 5.11). */
  crisis: boolean;
}

/** A review as the public sees it: no client name, so nobody can be recognised. */
export interface PublicReviewDto {
  rating: number;
  comment: string | null;
  at: string;
  lawyerName: string;
}

export interface FirmPageDto extends FirmCardDto {
  /** The newest reviews. */
  reviewList: PublicReviewDto[];
  about: string | null;
  website: string | null;
  phone: string;
  vatNote: string | null;
  accountType: AccountType;
  register: RegisterDto;
  offices: {
    line1: string;
    line2: string | null;
    town: string;
    postcode: string;
    mapUrl: string;
  }[];
  services: PublicServiceDto[];
  talkNow: { minutes: TalkNowMinutes; pricePence: number }[];
  lawyers: LawyerCardDto[];
}

export interface LawyerPageDto extends LawyerCardDto {
  rating: number | null;
  reviews: number;
  reviewList: PublicReviewDto[];
  register: RegisterDto;
  services: {
    id: string;
    name: string;
    durationMinutes: number;
    pricePence: number;
    priceType: PriceType;
  }[];
}

export interface SlotDto {
  start: string;
  end: string;
  lawyerId: string;
}

/** The numbers at the top of the admin dashboard. */
export interface AdminDashboardDto {
  waiting: { firms: number; lawyers: number; documents: number };
  firms: { approved: number; settingUp: number; suspended: number };
  lawyers: { approved: number };
  /** Emails and texts written in the last 24 hours. */
  messagesToday: number;
  /** Calls happening now, and talk-now requests waiting for a lawyer. */
  live: { calls: number; requests: number };
  /** Appointments today (UK), and how many are still to come. */
  today: { bookings: number; upcoming: number };
  disputes: { open: number; overdue: number };
  appealsPending: number;
  /** This UK month: what clients paid (less refunds) and our fees earned. */
  month: { paymentsPence: number; feesPence: number };
  /** Firms and lawyers the nightly job suspended that are still suspended. */
  autoSuspended: number;
  /** Open register re-checks, and those 14 days past due (red). */
  rechecks: { open: number; overdue: number };
}

/** The answer to starting a booking. */
export interface CheckoutDto {
  checkoutId: string;
  /** Set when nothing is owed: the booking is made, and this opens its page. */
  bookingToken: string | null;
  /** What the card is charged now, in pence. 0 for a free service. */
  payPence: number;
  /** For Stripe's payment form. Null when nothing is owed or Stripe is not connected. */
  clientSecret: string | null;
  publishableKey: string | null;
  /** Stripe is not connected on this machine: paying is a button. Never true in production. */
  standIn: boolean;
  /** The slot is held for the client until then. */
  expiresAt: string;
}

export interface BookingTokenDto {
  token: string;
}

/** What the client sees on their booking page. */
export interface ClientBookingDto {
  reference: string;
  status: BookingStatus;
  mode: ServiceMode;
  startsAt: string;
  endsAt: string;
  serviceName: string;
  firm: { name: string; slug: string; phone: string };
  lawyerName: string;
  /** In-person appointments only. */
  officeAddress: string | null;
  mapUrl: string | null;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  priceType: PriceType;
  pricePence: number;
  paidPence: number;
  /** Deposit bookings: what is still to pay to the firm. */
  remainingPence: number;
  refundedPence: number;
  /** Free to cancel or move until then (the firm's cut-off). */
  freeUntil: string;
  canCancel: boolean;
  /** What comes back if the client cancels now. */
  cancelRefundPence: number;
  canReschedule: boolean;
  /** client, firm or admin. */
  cancelledBy: string | null;
  /** The appointment was moved: the link to the new booking's page. */
  movedToToken: string | null;
  /** Video appointments still to happen: when the room opens (10 minutes before the start). */
  callOpensAt: string | null;
  canReview: boolean;
  review: ReviewDto | null;
  /** The client has reported a problem that is not yet resolved. */
  reported: boolean;
}

export interface ReviewDto {
  rating: number;
  comment: string | null;
  at: string;
}

export interface BookingRowDto {
  id: string;
  reference: string;
  status: BookingStatus;
  type: BookingType;
  mode: ServiceMode;
  source: BookingSource;
  startsAt: string;
  endsAt: string;
  serviceName: string;
  clientName: string;
  lawyer: { id: string; name: string };
  priceType: PriceType;
  pricePence: number;
  chargedPence: number;
}

export interface BookingDetailDto extends BookingRowDto {
  clientEmail: string;
  clientPhone: string;
  summary: string | null;
  officeAddress: string | null;
  isNewClient: boolean;
  feeType: FeeType;
  feePence: number;
  /** Taken from the client's payment. */
  applicationFeePence: number;
  /** Goes on the monthly invoice. */
  invoiceFeePence: number;
  feeStatus: FeeStatus;
  payment: { amountPence: number; refundedPence: number; feeReversedPence: number } | null;
  /** "Already my client" (PRD 5.8.8). */
  appeal: AppealSummaryDto | null;
  /** The firm can still ask for the new-client fee to be dropped. */
  canAppeal: boolean;
  refunds: { at: string; amountPence: number; reason: string; automatic: boolean }[];
  timeline: { at: string; type: string; note: string | null }[];
  createdAt: string;
  cancelledBy: string | null;
  cancelReason: string | null;
  review: ReviewDto | null;
  /** The firm can still cancel it (full refund to the client). */
  canCancel: boolean;
  /** The start time has passed and nobody has said what happened. */
  canMarkOutcome: boolean;
  /** A problem with this booking is with the platform team. */
  disputeOpen: boolean;
  /** Video only: the first time each side was in the room. */
  clientJoinedAt: string | null;
  lawyerJoinedAt: string | null;
}

/** Today's appointments, soonest first (P-23). */
export interface MyDayDto {
  /** The UK day, YYYY-MM-DD. */
  date: string;
  bookings: (BookingRowDto & {
    clientPhone: string;
    officeAddress: string | null;
    mapUrl: string | null;
  })[];
}

/** The firm's own booking link and the widget code (P-15). */
export interface BookingLinkDto {
  url: string;
  widget: string;
}

export interface AdminBookingRowDto extends BookingRowDto {
  firm: { id: string; name: string };
}

export interface AdminBookingDetailDto extends BookingDetailDto {
  firm: { id: string; name: string };
  /** What the client has paid and not had back: the most that can be refunded. */
  refundablePence: number;
  disputes: { id: string; status: DisputeStatus; createdAt: string }[];
}

export interface DisputeRowDto {
  id: string;
  status: DisputeStatus;
  /** client or admin. */
  openedBy: string;
  message: string;
  createdAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  /** Answer within 24 hours, settle within five working days (PRD 5.9). */
  acknowledgeBy: string;
  resolveBy: string;
  booking: { id: string; reference: string; clientName: string; serviceName: string };
  firm: { id: string; name: string };
}

export interface DisputeDetailDto extends DisputeRowDto {
  resolution: string | null;
  client: { email: string; phone: string };
  notes: { id: string; at: string; author: string; body: string }[];
}

/** What the call room page needs: where we are in time and who is there. */
export interface CallDto {
  role: "client" | "lawyer";
  status: BookingStatus;
  /** early = the room is not open yet; open = join now; over = nothing to join. */
  phase: "early" | "open" | "over";
  serviceName: string;
  /** The person on the other side. */
  otherName: string;
  opensAt: string;
  startsAt: string;
  endsAt: string;
  /** The server's clock, so the countdown does not depend on the device's. */
  now: string;
  youJoined: boolean;
  otherJoined: boolean;
  /** A side still missing at this moment counts as a no-show. */
  noShowAt: string;
  /** No video service is connected (local only): the room shows your own camera. */
  standIn: boolean;
  type: BookingType;
  /** Talk now: the lawyer can accept until then (status requested). */
  acceptBy: string | null;
  /** Talk now: both must be in the room by then, or it is a no-show with no charge. */
  joinBy: string | null;
  /** Talk now: the minutes bought. */
  minutes: number | null;
}

/** What the talk-now steps need about one lawyer (C-10). */
export interface TalkNowOptionsDto {
  lawyer: LawyerCardDto;
  /** False = no call can start now; `reason` says why. */
  available: boolean;
  reason: string | null;
  blocks: { minutes: TalkNowMinutes; pricePence: number }[];
  areas: { id: string; name: string; crisis: boolean }[];
}

/** The lawyer's online switch (P-19). */
export interface PresenceDto {
  status: PresenceStatus;
  /** Why the switch cannot be turned on (PRD 5.3). Empty = it can. */
  blockers: string[];
}

/** A talk-now request waiting for the lawyer's answer (P-20). */
export interface IncomingRequestDto {
  id: string;
  clientName: string;
  summary: string | null;
  /** "Talk now: Immigration, 30 minutes". */
  serviceName: string;
  minutes: number;
  pricePence: number;
  isNewClient: boolean;
  acceptBy: string;
  now: string;
}

export interface PushStateDto {
  /** Null = push alerts are not set up on this server. */
  publicKey: string | null;
}

export interface CallJoinDto {
  /** Null in stand-in mode. */
  url: string | null;
  token: string | null;
}

// ── Fees and firm billing ───────────────────────────────────────────────────────────────────

export interface AppealSummaryDto {
  status: AppealStatus;
  note: string;
  at: string;
  /** What the platform team answered. */
  reason: string | null;
  decidedAt: string | null;
}

/** An earlier booking by the same person at the same firm, for the admin to judge an appeal. */
export interface AppealMatchDto {
  reference: string;
  status: BookingStatus;
  source: BookingSource;
  startsAt: string;
  sameEmail: boolean;
  samePhone: boolean;
}

export interface AppealRowDto extends AppealSummaryDto {
  id: string;
  firm: { id: string; name: string };
  booking: {
    id: string;
    reference: string;
    source: BookingSource;
    status: BookingStatus;
    startsAt: string;
    bookedAt: string;
    clientName: string;
    clientEmail: string;
    clientPhone: string;
    serviceName: string;
    feePence: number;
    feeStatus: FeeStatus;
  };
  /** Other bookings at this firm with the same email or phone, oldest first. */
  matches: AppealMatchDto[];
}

export interface InvoiceLineDto {
  description: string;
  amountPence: number;
  bookingReference: string | null;
}

export interface InvoiceDto {
  id: string;
  number: string;
  /** YYYY-MM. */
  period: string;
  totalPence: number;
  status: InvoiceStatus;
  createdAt: string;
  paidAt: string | null;
  attempts: number;
  nextAttemptAt: string | null;
  lastError: string | null;
  pdfReady: boolean;
  lines: InvoiceLineDto[];
}

export interface AdminInvoiceDto extends InvoiceDto {
  firm: { id: string; name: string; hasCard: boolean; hidden: boolean };
  paidByHand: boolean;
}

export interface FirmInvoicesDto {
  /** True while an unpaid invoice keeps the firm out of the marketplace. */
  hidden: boolean;
  /** Fees earned and not yet invoiced. */
  comingPence: number;
  invoices: InvoiceDto[];
}

/** This month for the firm (P-27). Money in pence. */
export interface FirmDashboardDto {
  /** YYYY-MM. */
  month: string;
  bookings: number;
  /** Paid by clients this month and not given back. */
  incomePence: number;
  newClients: number;
  /** Fees earned or still to be decided on this month's bookings. */
  feesPence: number;
  bySource: { source: BookingSource; bookings: number; incomePence: number }[];
  /** One entry per day of the month so far. */
  days: { date: string; bookings: number }[];
}

// ── Phase 9 ───────────────────────────────────────────────────────────────────────────────

export interface NotificationPrefDto {
  key: NotificationKey;
  email: boolean;
  /** Null = this kind has no push alert, or the person gets no push alerts (not a lawyer). */
  push: boolean | null;
}

export interface CalendarStatusDto {
  /** The signed-in member's own lawyer calendar. Null = none linked. */
  connection: {
    provider: CalendarProvider;
    accountEmail: string;
    syncedAt: string | null;
    lastError: string | null;
  } | null;
  /** No OAuth keys on this machine: connecting links a made-up calendar. Never in production. */
  standIn: boolean;
}

/** A manager's view of which lawyers have a calendar linked. */
export interface LawyerCalendarDto {
  lawyerId: string;
  name: string;
  provider: CalendarProvider | null;
  syncedAt: string | null;
  lastError: string | null;
}

export interface DataRequestPreviewDto {
  emailMasked: string;
  bookings: number;
  /** Live bookings still to come: deleting is refused until they are over. */
  upcoming: number;
  firms: string[];
  messages: number;
}

export interface DataRequestRowDto {
  id: string;
  kind: DataRequestKind;
  emailMasked: string;
  bookings: number;
  handledBy: string;
  at: string;
}

export interface ImpersonationDto {
  firmId: string;
  firmName: string;
  endsAt: string;
}
