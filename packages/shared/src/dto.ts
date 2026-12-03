import type { FirmStatus, LawyerStatus, Regulator, Role } from "./enums.js";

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
  firm: { id: string; name: string; slug: string; status: FirmStatus } | null;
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
