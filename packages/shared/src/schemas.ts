import { z } from "zod";
import {
  BOOKING_SOURCES,
  CALENDAR_PROVIDERS,
  CHECK_KINDS,
  NOTIFICATION_KEYS,
  BOOKING_STATUSES,
  APPEAL_STATUSES,
  DISPUTE_STATUSES,
  INVOICE_STATUSES,
  DOCUMENT_TYPES,
  FIRM_STATUSES,
  LANGUAGES,
  LAWYER_STATUSES,
  LEGAL_KEYS,
  OUTCOMES,
  PRICE_TYPES,
  REGULATORS,
  ACCOUNT_TYPES,
  FIRM_REGULATORS,
  INDIVIDUAL_REGULATORS,
  IAA_CATEGORIES,
  type Regulator,
  SEARCH_MILES,
  SERVICE_MODES,
  SETTINGS,
  SETTING_KEYS,
  TALK_NOW_MINUTES,
  type SettingKey,
} from "./enums.js";

const text = (max: number) => z.string().trim().min(1, "This is required").max(max);

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email("Enter a valid email address"));

export const passwordSchema = z
  .string()
  .min(10, "Use at least 10 characters")
  .max(200, "Use 200 characters or fewer");

/** UK numbers only, stored as +44… so the same person always matches. */
export const phoneSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[\s()-]/g, ""))
  .transform((value) =>
    value.startsWith("0044")
      ? `+44${value.slice(4)}`
      : value.startsWith("0")
        ? `+44${value.slice(1)}`
        : value,
  )
  .pipe(z.string().regex(/^\+44[1-9]\d{8,9}$/, "Enter a UK phone number"));

/** A bot fills every field; a person never sees this one. */
const honeypot = { website: z.string().max(200).optional() };
const turnstile = { turnstileToken: z.string().max(4000).optional() };

export const idParamSchema = z.object({ id: z.uuid() });
export type IdParam = z.infer<typeof idParamSchema>;

export const tokenParamSchema = z.object({ token: z.string().min(20).max(200) });
export type TokenParam = z.infer<typeof tokenParamSchema>;

export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  q: z.string().trim().max(100).optional(),
});
export type PageQuery = z.infer<typeof pageQuerySchema>;

export const loginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(200) });
export type LoginInput = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema, ...honeypot, ...turnstile });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: passwordSchema,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

const regulatorNumberSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9 ]{3,14}$/, "Enter the number on the register")
  .transform((value) => value.replace(/\s+/g, "").toUpperCase());

const iaaLevelSchema = z.coerce.number().int().min(1, "Pick a level").max(3, "Pick a level");
const iaaCategoriesSchema = z.array(z.enum(IAA_CATEGORIES)).max(2);

/**
 * P-01 and P-39: a firm signs up, or one lawyer on their own (owner and lawyer in one login).
 * Which regulators may open which account follows PRD 5.10.
 */
export const firmSignupSchema = z
  .object({
    accountType: z.enum(ACCOUNT_TYPES).default("firm"),
    regulator: z.enum(REGULATORS).default("sra"),
    regulatorNumber: regulatorNumberSchema,
    /** The firm's name. An individual account takes the lawyer's own name. */
    firmName: text(120).optional(),
    ownerName: text(100),
    email: emailSchema,
    phone: phoneSchema,
    password: passwordSchema,
    iaaLevel: iaaLevelSchema.optional(),
    iaaCategories: iaaCategoriesSchema.optional(),
    /** BSB individuals: "I am a Public Access barrister". */
    publicAccess: z.boolean().optional(),
    acceptTerms: z.literal(true, "Accept the firm terms to continue"),
    ...honeypot,
    ...turnstile,
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    const allowed: readonly Regulator[] =
      v.accountType === "firm" ? FIRM_REGULATORS : INDIVIDUAL_REGULATORS;
    if (!allowed.includes(v.regulator)) {
      issue(
        "regulator",
        v.regulator === "iaa"
          ? "The IAA registers organisations, so IAA advisers join as a firm, even a sole adviser."
          : "Barristers join as individual lawyers. Firms regulated by the BSB cannot join yet.",
      );
    }
    if (v.accountType === "firm" && !v.firmName) issue("firmName", "Enter the firm's name");
    if (v.regulator === "sra" && !/^\d{4,8}$/.test(v.regulatorNumber.replace(/^SRA/, ""))) {
      issue("regulatorNumber", "Enter the SRA number (digits only)");
    }
    if (v.regulator === "iaa") {
      if (!v.iaaLevel) issue("iaaLevel", "Pick the firm's IAA level");
      if (!v.iaaCategories?.length) issue("iaaCategories", "Pick at least one category");
    }
    if (v.accountType === "individual" && v.regulator === "bsb" && v.publicAccess !== true) {
      issue(
        "publicAccess",
        "Individual accounts are for Public Access barristers. Tick the box if you are one.",
      );
    }
  });
export type FirmSignupInput = z.infer<typeof firmSignupSchema>;

export const inviteCreateSchema = z.object({
  name: text(100),
  email: emailSchema,
  role: z.enum(["lawyer", "firm_admin"]).default("lawyer"),
});
export type InviteCreateInput = z.infer<typeof inviteCreateSchema>;

/** A form field that arrives as a JSON list (multipart forms only carry strings). */
const jsonList = <T extends z.ZodType>(item: T) =>
  z.preprocess((value) => {
    if (typeof value !== "string") return value;
    try {
      return JSON.parse(value) as unknown;
    } catch {
      return value;
    }
  }, z.array(item));

const futureDate = z.iso
  .date("Enter a date")
  .refine(
    (value) => value > new Date().toISOString().slice(0, 10),
    "The date must be in the future",
  );

/** A multipart tick box: "true" or "on" when ticked. */
const formTick = z.preprocess((v) => v === true || v === "true" || v === "on", z.boolean());

export const lawyerDetailsSchema = z.object({
  regulator: z.enum(REGULATORS),
  regulatorNumber: regulatorNumberSchema,
  /** IAA advisers only: their level and categories (PRD W2 step 2). */
  iaaLevel: z.preprocess((v) => (v === "" ? undefined : v), iaaLevelSchema.optional()),
  iaaCategories: jsonList(z.enum(IAA_CATEGORIES)).pipe(iaaCategoriesSchema).optional(),
  /** BSB only: "I am a Public Access barrister". */
  publicAccess: formTick.optional(),
  areaIds: jsonList(z.uuid()).pipe(z.array(z.uuid()).min(1, "Pick at least one area").max(10)),
  languages: jsonList(z.enum(LANGUAGES)).pipe(
    z.array(z.enum(LANGUAGES)).min(1, "Pick at least one language").max(10),
  ),
  certificateExpiry: futureDate,
});
export type LawyerDetailsInput = z.infer<typeof lawyerDetailsSchema>;

/** Accepting an invite. A lawyer also sends their details and files; front desk only a password. */
export const inviteAcceptSchema = z.object({
  password: passwordSchema,
  acceptTerms: z.preprocess((v) => v === true || v === "true", z.literal(true, "Accept the terms")),
  regulator: lawyerDetailsSchema.shape.regulator.optional(),
  regulatorNumber: lawyerDetailsSchema.shape.regulatorNumber.optional(),
  iaaLevel: lawyerDetailsSchema.shape.iaaLevel,
  iaaCategories: lawyerDetailsSchema.shape.iaaCategories,
  publicAccess: lawyerDetailsSchema.shape.publicAccess,
  areaIds: lawyerDetailsSchema.shape.areaIds.optional(),
  languages: lawyerDetailsSchema.shape.languages.optional(),
  certificateExpiry: lawyerDetailsSchema.shape.certificateExpiry.optional(),
});
export type InviteAcceptInput = z.infer<typeof inviteAcceptSchema>;

export const memberRoleSchema = z.object({ role: z.enum(["lawyer", "firm_admin"]) });
export type MemberRoleInput = z.infer<typeof memberRoleSchema>;

export const auditQuerySchema = pageQuerySchema.extend({ firmId: z.uuid().optional() });
export type AuditQuery = z.infer<typeof auditQuerySchema>;

export const messageQuerySchema = pageQuerySchema.extend({
  channel: z.enum(["email", "sms"]).optional(),
});
export type MessageQuery = z.infer<typeof messageQuerySchema>;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || null)
    .nullish()
    .transform((value) => value ?? null);

const languagesList = jsonList(z.enum(LANGUAGES)).pipe(
  z.array(z.enum(LANGUAGES)).min(1, "Pick at least one language").max(LANGUAGES.length),
);

/** Step 1 of onboarding and the firm profile page. Sent as a multipart form (optional logo). */
export const firmProfileSchema = z.object({
  about: z
    .string()
    .trim()
    .min(40, "Write at least a couple of sentences about the firm")
    .max(2000, "Use 2,000 characters or fewer"),
  phone: phoneSchema,
  website: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? null : value),
    z
      .string()
      .trim()
      .max(200)
      .regex(/^https:\/\/[^\s/]+\.[^\s]+$/i, "Enter the full address, starting with https://")
      .nullish()
      .transform((value) => value ?? null),
  ),
  vatNote: optionalText(200),
  languages: languagesList,
});
export type FirmProfileInput = z.infer<typeof firmProfileSchema>;

export const postcodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .transform((value) => value.replace(/\s+/g, ""))
  .pipe(z.string().regex(/^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/, "Enter a UK postcode"))
  .transform((value) => `${value.slice(0, -3)} ${value.slice(-3)}`);

export const officeSchema = z.object({
  /** Set for an office that already exists, so it keeps its id. */
  id: z.uuid().optional(),
  line1: text(120),
  line2: optionalText(120),
  town: text(80),
  postcode: postcodeSchema,
});
export type OfficeInput = z.infer<typeof officeSchema>;

/** Step 2 of onboarding: where the firm is and what it does. */
export const firmOfficesSchema = z
  .object({
    offices: z.array(officeSchema).max(10),
    areaIds: z.array(z.uuid()).min(1, "Pick at least one area").max(20),
    /** Individual accounts only: no office, clients meet by video or phone (P-39). */
    remoteOnly: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (!v.remoteOnly && v.offices.length === 0) {
      ctx.addIssue({ code: "custom", path: ["offices"], message: "Add at least one office" });
    }
  });
export type FirmOfficesInput = z.infer<typeof firmOfficesSchema>;

/** A new insurance document or practising certificate. Sent as a multipart form with `file`. */
export const documentUploadSchema = z.object({
  type: z.enum(DOCUMENT_TYPES),
  expiresOn: futureDate,
  /** Whose certificate. Left out by a lawyer uploading their own. */
  lawyerId: z.uuid().optional(),
});
export type DocumentUploadInput = z.infer<typeof documentUploadSchema>;

export const legalKeyParamSchema = z.object({ key: z.enum(LEGAL_KEYS) });
export type LegalKeyParam = z.infer<typeof legalKeyParamSchema>;

export const legalPublishSchema = z.object({
  title: text(120),
  body: z.string().trim().min(20, "The document is too short").max(100_000),
});
export type LegalPublishInput = z.infer<typeof legalPublishSchema>;

export const cardConfirmSchema = z.object({ setupIntentId: z.string().min(5).max(200) });
export type CardConfirmInput = z.infer<typeof cardConfirmSchema>;

export const reasonSchema = z.object({
  reason: z.string().trim().min(5, "Give a reason the firm can act on").max(1000),
});
export type ReasonInput = z.infer<typeof reasonSchema>;

/** Approving a firm: the admin has confirmed it through the contact details on the register. */
/** Approving needs every check ticked first (PRD 5.10); the body carries nothing. */
export const firmApproveSchema = z.object({});
export type FirmApproveInput = z.infer<typeof firmApproveSchema>;

export const adminFirmQuerySchema = pageQuerySchema.extend({
  status: z.enum(FIRM_STATUSES).optional(),
});
export type AdminFirmQuery = z.infer<typeof adminFirmQuerySchema>;

export const adminLawyerQuerySchema = pageQuerySchema.extend({
  status: z.enum(LAWYER_STATUSES).optional(),
});
export type AdminLawyerQuery = z.infer<typeof adminLawyerQuerySchema>;

/** One of the four checks, ticked by a verifier. Register ticks carry what was seen. */
export const checkSchema = z.object({
  kind: z.enum(CHECK_KINDS),
  items: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
});
export type CheckInput = z.infer<typeof checkSchema>;
export const checkKindParamSchema = z.object({ id: z.uuid(), kind: z.enum(CHECK_KINDS) });
export type CheckKindParam = z.infer<typeof checkKindParamSchema>;

/** A re-check passed: the register ticks seen this time. */
export const recheckPassSchema = z.object({
  items: z.array(z.string().trim().min(1).max(40)).max(10),
});
export type RecheckPassInput = z.infer<typeof recheckPassSchema>;

export const videoCheckBookSchema = z.object({ start: z.iso.datetime() });
export type VideoCheckBookInput = z.infer<typeof videoCheckBookSchema>;

/** A-23: platform staff and their linked firm (PRD 5.13). */
export const STAFF_KINDS = ["admin", "support", "verifier"] as const;
export const staffCreateSchema = z.object({
  name: text(100),
  email: emailSchema,
  kind: z.enum(STAFF_KINDS),
  linkedFirmId: z
    .uuid()
    .nullish()
    .transform((value) => value ?? null),
});
export type StaffCreateInput = z.infer<typeof staffCreateSchema>;
export const staffUpdateSchema = staffCreateSchema.pick({ kind: true, linkedFirmId: true });
export type StaffUpdateInput = z.infer<typeof staffUpdateSchema>;

/** CILEx lawyers: our team's tick that they are authorised for immigration work (PRD 5.10). */
export const immigrationAuthSchema = z.object({ authorised: z.boolean() });
export type ImmigrationAuthInput = z.infer<typeof immigrationAuthSchema>;

export const areaSchema = z.object({
  name: text(60),
  intro: optionalText(600),
  crisis: z.boolean().default(false),
  /** Immigration work: needs an IAA level and category, and a CILEx lawyer needs authorisation. */
  immigration: z.boolean().default(false),
  blocked: z.boolean().default(false),
});
export type AreaInput = z.infer<typeof areaSchema>;

export const areaOrderSchema = z.object({ ids: z.array(z.uuid()).min(1).max(200) });
export type AreaOrderInput = z.infer<typeof areaOrderSchema>;

const pence = z.number("Enter a price").int("Enter a price in whole pence").min(0).max(10_000_000);

/** A service (PRD 5.2). The price limits are checked by the API against the admin settings. */
export const serviceSchema = z
  .object({
    name: text(100),
    areaId: z.uuid("Pick an area of law"),
    description: text(500),
    durationMinutes: z
      .number()
      .int()
      .min(15, "At least 15 minutes")
      .max(120, "At most 120 minutes")
      .refine((value) => value % 15 === 0, "Use steps of 15 minutes"),
    modes: z.array(z.enum(SERVICE_MODES)).min(1, "Pick at least one way to meet").max(3),
    priceType: z.enum(PRICE_TYPES),
    pricePence: pence,
    depositPence: pence.nullish().transform((value) => value ?? null),
    lawyerIds: z.array(z.uuid()).min(1, "Pick at least one lawyer").max(100),
    included: text(1000),
    notIncluded: optionalText(1000),
    keyStages: optionalText(1000),
    timescale: optionalText(300),
    vatNote: optionalText(200),
    /** Immigration and asylum services only (PRD 5.10). */
    requiredIaaLevel: iaaLevelSchema.nullish().transform((value) => value ?? null),
    iaaCategory: z
      .enum(IAA_CATEGORIES)
      .nullish()
      .transform((value) => value ?? null),
    hidden: z.boolean().default(false),
  })
  .superRefine((service, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (service.priceType === "free" && service.pricePence !== 0) {
      issue("pricePence", "A free service has no price");
    }
    if (service.priceType !== "free" && service.pricePence <= 0) {
      issue("pricePence", "Enter a price above £0");
    }
    if (service.priceType === "deposit") {
      const deposit = service.depositPence;
      if (deposit === null || deposit <= 0 || deposit >= service.pricePence) {
        issue("depositPence", "The deposit must be more than £0 and less than the price");
      }
    } else if (service.depositPence !== null) {
      issue("depositPence", "Only a deposit service has a deposit");
    }
  });
export type ServiceInput = z.infer<typeof serviceSchema>;

export const idsSchema = z.object({ ids: z.array(z.uuid()).min(1).max(200) });
export type IdsInput = z.infer<typeof idsSchema>;

export const talkNowPricesSchema = z.object({
  prices: z
    .array(
      z.object({
        minutes: z.union(TALK_NOW_MINUTES.map((minutes) => z.literal(minutes))),
        enabled: z.boolean(),
        pricePence: pence,
      }),
    )
    .length(TALK_NOW_MINUTES.length)
    .refine(
      (prices) => new Set(prices.map((price) => price.minutes)).size === prices.length,
      "Each block once",
    ),
});
export type TalkNowPricesInput = z.infer<typeof talkNowPricesSchema>;

/** PRD W3 step 4. */
export const bookingSettingsSchema = z.object({
  cutoffHours: z.number().int().min(2, "At least 2 hours").max(48, "At most 48 hours"),
  bufferMinutes: z
    .number()
    .int()
    .min(0)
    .max(120, "At most 120 minutes")
    .refine((value) => value % 5 === 0, "Use steps of 5 minutes"),
  windowDays: z.number().int().min(1, "At least 1 day").max(365, "At most 365 days"),
  minNoticeHours: z.number().int().min(0).max(168, "At most 7 days"),
});
export type BookingSettingsInput = z.infer<typeof bookingSettingsSchema>;

const clock = z
  .string()
  .regex(/^([01]\d|2[0-3]):(00|15|30|45)$/, "Use a time on the quarter hour")
  .transform((value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3)));

/** A lawyer's whole working week, replaced in one go. Times are UK time. */
export const workingHoursSchema = z.object({
  hours: z
    .array(
      z
        .object({ weekday: z.number().int().min(0).max(6), start: clock, end: clock })
        .refine((block) => block.start < block.end, {
          path: ["end"],
          message: "The end must be after the start",
        }),
    )
    .max(21)
    .refine(
      (blocks) =>
        blocks.every((a, i) =>
          blocks.every(
            (b, j) => i === j || a.weekday !== b.weekday || a.end <= b.start || b.end <= a.start,
          ),
        ),
      "Two blocks on the same day overlap",
    ),
});
export type WorkingHoursInput = z.infer<typeof workingHoursSchema>;

/** Whole days off, first and last day included. */
export const timeOffSchema = z
  .object({
    from: z.iso.date("Enter a date"),
    to: z.iso.date("Enter a date"),
    note: optionalText(100),
  })
  .refine((value) => value.from <= value.to, {
    path: ["to"],
    message: "The last day must be on or after the first day",
  });
export type TimeOffInput = z.infer<typeof timeOffSchema>;

export const lawyerTimeOffParamSchema = z.object({ id: z.uuid(), timeOffId: z.uuid() });
export type LawyerTimeOffParam = z.infer<typeof lawyerTimeOffParamSchema>;

export const settingsSchema = z.object(
  Object.fromEntries(
    SETTING_KEYS.map((key) => [
      key,
      z
        .number("Enter a number")
        .int("Enter a whole number")
        .min(SETTINGS[key].min, "Too low")
        .max(SETTINGS[key].max, "Too high"),
    ]),
  ) as Record<SettingKey, z.ZodNumber>,
);
export type SettingsInput = z.infer<typeof settingsSchema>;

export const slugParamSchema = z.object({
  slug: z
    .string()
    .max(120)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
});
export type SlugParam = z.infer<typeof slugParamSchema>;

const flag = z
  .enum(["1", "true"])
  .optional()
  .transform((value) => value !== undefined);

/** Directory filters. They live in the page's address, so a search can be shared. */
export const directoryQuerySchema = z.object({
  area: slugParamSchema.shape.slug.optional(),
  language: z.enum(LANGUAGES).optional(),
  near: z.string().trim().max(60).optional(),
  miles: z.coerce
    .number()
    .refine((value) => (SEARCH_MILES as readonly number[]).includes(value))
    .optional(),
  online: flag,
  mode: z.enum(SERVICE_MODES).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});
export type DirectoryQuery = z.infer<typeof directoryQuerySchema>;

export const slotsQuerySchema = z.object({
  serviceId: z.uuid(),
  /** Left out = any lawyer. */
  lawyerId: z.uuid().optional(),
  /** First UK day to show. Left out = today. */
  from: z.iso.date().optional(),
  days: z.coerce.number().int().min(1).max(14).default(7),
});
export type SlotsQuery = z.infer<typeof slotsQuerySchema>;

/** A client booking an appointment (C-17). The slot is held while they pay. */
export const checkoutSchema = z.object({
  serviceId: z.uuid(),
  mode: z.enum(SERVICE_MODES),
  /** Left out = any lawyer. */
  lawyerId: z.uuid().optional(),
  start: z.iso.datetime(),
  name: z.string().trim().min(2, "Enter your full name").max(100),
  email: emailSchema,
  phone: phoneSchema,
  summary: z.string().trim().max(1000).optional(),
  acceptTerms: z.literal(true, "Please accept the terms to continue"),
  crisisAccepted: z.boolean().optional(),
  /** firm_link when the booking came through the firm's own link or widget. */
  source: z.enum(BOOKING_SOURCES).default("marketplace"),
  ...honeypot,
  ...turnstile,
});
export type CheckoutInput = z.infer<typeof checkoutSchema>;

/** A client asking to talk to an online lawyer now (C-10). The card is held, not charged. */
export const talkNowSchema = z.object({
  minutes: z.union(TALK_NOW_MINUTES.map((minutes) => z.literal(minutes))),
  areaId: z.uuid(),
  name: z.string().trim().min(2, "Enter your full name").max(100),
  email: emailSchema,
  phone: phoneSchema,
  summary: z.string().trim().min(10, "Say in a line or two what it is about").max(1000),
  acceptTerms: z.literal(true, "Please accept the terms to continue"),
  crisisAccepted: z.boolean().optional(),
  ...honeypot,
  ...turnstile,
});
export type TalkNowInput = z.infer<typeof talkNowSchema>;

export const presenceSchema = z.object({ online: z.boolean() });
export type PresenceInput = z.infer<typeof presenceSchema>;

/** What a browser hands over when it agrees to get push alerts. */
export const pushSubscriptionSchema = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(1000),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(10).max(100) }),
});
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

export const pushEndpointSchema = z.object({ endpoint: z.url().max(1000) });
export type PushEndpointInput = z.infer<typeof pushEndpointSchema>;

export const bookingQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  lawyerId: z.uuid().optional(),
  status: z.enum(BOOKING_STATUSES).optional(),
  source: z.enum(BOOKING_SOURCES).optional(),
  /** UK days, both included. */
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});
export type BookingQuery = z.infer<typeof bookingQuerySchema>;

export const bookingCalendarQuerySchema = z.object({
  /** First UK day. Left out = today. */
  from: z.iso.date().optional(),
  days: z.coerce.number().int().min(1).max(7).default(7),
  lawyerId: z.uuid().optional(),
});
export type BookingCalendarQuery = z.infer<typeof bookingCalendarQuerySchema>;

/** Moving an appointment to another free time. */
export const rescheduleSchema = z.object({ start: z.iso.datetime() });
export type RescheduleInput = z.infer<typeof rescheduleSchema>;

export const bookingSlotsQuerySchema = z.object({
  from: z.iso.date().optional(),
  days: z.coerce.number().int().min(1).max(14).default(7),
});
export type BookingSlotsQuery = z.infer<typeof bookingSlotsQuerySchema>;

export const reportSchema = z.object({
  message: z.string().trim().min(10, "Tell us what happened in a sentence or two").max(2000),
});
export type ReportInput = z.infer<typeof reportSchema>;

export const reviewSchema = z.object({
  rating: z.coerce.number().int().min(1, "Choose 1 to 5 stars").max(5),
  comment: z.string().trim().max(1000).optional(),
});
export type ReviewInput = z.infer<typeof reviewSchema>;

export const outcomeSchema = z.object({ outcome: z.enum(OUTCOMES) });
export type OutcomeInput = z.infer<typeof outcomeSchema>;

export const adminBookingQuerySchema = pageQuerySchema.extend({
  status: z.enum(BOOKING_STATUSES).optional(),
  firmId: z.uuid().optional(),
});
export type AdminBookingQuery = z.infer<typeof adminBookingQuerySchema>;

/** Left out = everything the client has paid and not had back. */
export const refundSchema = z.object({
  amountPence: z.number().int().positive().max(10_000_000).optional(),
  reason: z.string().trim().min(5, "Say why, for the record").max(1000),
});
export type RefundInput = z.infer<typeof refundSchema>;

export const disputeQuerySchema = pageQuerySchema.extend({
  status: z.enum(DISPUTE_STATUSES).optional(),
});
export type DisputeQuery = z.infer<typeof disputeQuerySchema>;

export const disputeCreateSchema = z.object({
  bookingId: z.uuid(),
  message: z.string().trim().min(10, "Describe the problem").max(2000),
});
export type DisputeCreateInput = z.infer<typeof disputeCreateSchema>;

export const disputeUpdateSchema = z
  .object({
    status: z.enum(DISPUTE_STATUSES),
    resolution: z.string().trim().max(2000).optional(),
  })
  .refine((value) => value.status !== "resolved" || (value.resolution?.length ?? 0) >= 5, {
    path: ["resolution"],
    message: "Say how it was resolved",
  });
export type DisputeUpdateInput = z.infer<typeof disputeUpdateSchema>;

export const noteSchema = z.object({ body: z.string().trim().min(2, "Write a note").max(2000) });
export type NoteInput = z.infer<typeof noteSchema>;

// ── Fees and firm billing ───────────────────────────────────────────────────────────────────

export const appealSchema = z.object({
  note: z.string().trim().min(10, "Say how you know this client, in a line or two").max(1000),
});
export type AppealInput = z.infer<typeof appealSchema>;

export const appealDecisionSchema = z.object({
  accept: z.boolean(),
  reason: z.string().trim().min(5, "Say why, for the record").max(1000),
});
export type AppealDecisionInput = z.infer<typeof appealDecisionSchema>;

export const appealQuerySchema = pageQuerySchema.extend({
  status: z.enum(APPEAL_STATUSES).optional(),
});
export type AppealQuery = z.infer<typeof appealQuerySchema>;

export const invoiceQuerySchema = pageQuerySchema.extend({
  status: z.enum(INVOICE_STATUSES).optional(),
  firmId: z.uuid().optional(),
});
export type InvoiceQuery = z.infer<typeof invoiceQuerySchema>;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
/** Bookings as CSV (P-29): UK dates, both included, a year at most. */
export const exportQuerySchema = z
  .object({ from: day, to: day })
  .refine((value) => !Number.isNaN(Date.parse(value.from)) && !Number.isNaN(Date.parse(value.to)), {
    path: ["from"],
    message: "Pick a date",
  })
  .refine((value) => value.from <= value.to, {
    path: ["to"],
    message: "The end date is before the start date",
  })
  .refine((value) => Date.parse(value.to) - Date.parse(value.from) <= 366 * 86_400_000, {
    path: ["to"],
    message: "Pick a year or less",
  });
export type ExportQuery = z.infer<typeof exportQuerySchema>;

// ── Phase 9 ───────────────────────────────────────────────────────────────────────────────

export const notificationPrefsSchema = z.object({
  prefs: z
    .array(z.object({ key: z.enum(NOTIFICATION_KEYS), email: z.boolean(), push: z.boolean() }))
    .min(1)
    .max(NOTIFICATION_KEYS.length),
});
export type NotificationPrefsInput = z.infer<typeof notificationPrefsSchema>;

export const calendarProviderParamSchema = z.object({ provider: z.enum(CALENDAR_PROVIDERS) });

export const calendarCallbackQuerySchema = z.object({
  state: z.string().min(10).max(2000),
  code: z.string().min(1).max(4000).optional(),
  error: z.string().max(200).optional(),
});
export type CalendarCallbackQuery = z.infer<typeof calendarCallbackQuerySchema>;

export const lawyerIdParamSchema = z.object({ lawyerId: z.uuid() });

export const dataRequestSchema = z.object({ email: emailSchema });
export type DataRequestInput = z.infer<typeof dataRequestSchema>;

export const dataDeleteSchema = z
  .object({
    email: emailSchema,
    /** The admin types the address again to confirm. */
    confirm: emailSchema,
  })
  .refine((value) => value.email === value.confirm, {
    path: ["confirm"],
    message: "Type the same email address again",
  });
export type DataDeleteInput = z.infer<typeof dataDeleteSchema>;

export const firmIdParamSchema = z.object({ firmId: z.uuid() });
