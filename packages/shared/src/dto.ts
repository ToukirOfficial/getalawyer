import type {
  DocumentStatus,
  DocumentType,
  FirmStatus,
  LawyerStatus,
  LegalKey,
  OnboardingStep,
  PriceType,
  Regulator,
  ServiceMode,
  Settings,
  TalkNowMinutes,
  Role,
} from "./enums.js";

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
    /** A newer version of the firm terms or DPA is waiting for the owner. */
    needsLegal: boolean;
  } | null;
  lawyer: { id: string; status: LawyerStatus } | null;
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
  sraNumber: string;
  status: FirmStatus;
  phone: string;
  about: string | null;
  website: string | null;
  vatNote: string | null;
  languages: string[];
  logoFileId: string | null;
  areaIds: string[];
  offices: OfficeDto[];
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
  sraNumber: string;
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
  registerUrl: string;
  documents: DocumentDto[];
}

export interface AdminFirmDto {
  id: string;
  name: string;
  slug: string;
  sraNumber: string;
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
  registerConfirmedAt: string | null;
  createdAt: string;
  /** What the SRA register said at the last look-up. Confirm the firm through these details. */
  sra: {
    name: string;
    authorised: boolean;
    checkedAt: string;
    registerUrl: string;
    offices: { address: string; postcode: string; phone: string; email: string }[];
  };
  steps: Record<OnboardingStep, boolean>;
  members: { id: string; name: string; email: string; role: Role; removed: boolean }[];
  lawyers: AdminLawyerRowDto[];
  documents: DocumentDto[];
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
  hidden: boolean;
}

export interface FirmLawyerDto {
  id: string;
  name: string;
  status: LawyerStatus;
}

/** Everything the services screen needs in one answer. */
export interface ServicesDto {
  services: ServiceDto[];
  lawyers: FirmLawyerDto[];
  /** The firm's own areas of law. */
  areas: { id: string; name: string }[];
  limits: { minPence: number; maxPence: number };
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
  logoFileId: string | null;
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
  miles: number | null;
}

export interface LawyerCardDto {
  id: string;
  name: string;
  photoFileId: string | null;
  firm: { slug: string; name: string };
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
}

export interface FirmPageDto extends FirmCardDto {
  about: string | null;
  website: string | null;
  phone: string;
  vatNote: string | null;
  sraNumber: string;
  sraRegisterUrl: string;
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
  regulator: Regulator;
  regulatorNumber: string;
  registerUrl: string;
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
}
