import { z } from "zod";
import { LANGUAGES, REGULATORS } from "./enums.js";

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

export const firmSignupSchema = z.object({
  firmName: text(120),
  sraNumber: z
    .string()
    .trim()
    .regex(/^\d{4,8}$/, "Enter the firm's SRA number (digits only)"),
  ownerName: text(100),
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema,
  acceptTerms: z.literal(true, "Accept the firm terms to continue"),
  ...honeypot,
  ...turnstile,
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

export const lawyerDetailsSchema = z.object({
  regulator: z.enum(REGULATORS),
  regulatorNumber: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{3,12}$/, "Enter the number on the register"),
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
