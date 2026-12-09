import { existsSync } from "node:fs";
import path from "node:path";

export const APP_CONFIG = Symbol("APP_CONFIG");

export interface AppConfig {
  isProduction: boolean;
  port: number;
  /** Browser origins allowed to call the API with cookies. */
  webOrigins: string[];
  /** Base URL used in links inside emails. */
  publicUrl: string;
  databaseUrl: string;
  /** Null = run queue jobs inline (tests). */
  redisUrl: string | null;
  jwtSecret: Uint8Array;
  accessTokenSeconds: number;
  refreshTokenDays: number;
  inviteDays: number;
  passwordResetMinutes: number;
  storageDir: string;
  mailFrom: string;
  /** Null = the SRA look-up answers from made-up firms (local and tests). */
  sraApiKey: string | null;
  /** Null = Turnstile not checked (tests only; refused in production). */
  turnstileSecret: string | null;
  /** Null = Stripe is not connected: payouts and the card use a local stand-in (never in production). */
  stripeSecretKey: string | null;
  stripePublishableKey: string | null;
  stripeWebhookSecret: string | null;
  /** Null = no video service: the call room runs as a local stand-in (never in production). */
  dailyApiKey: string | null;
  /** Web push (VAPID). Without both keys, alerts with the app closed are off. */
  vapidPublicKey: string | null;
  vapidPrivateKey: string | null;
  /** Null = Daily cannot call us (local): the API asks Daily who is in the room instead. */
  dailyWebhookSecret: string | null;
  /** Calendar sync OAuth apps (P-13). Without a pair, that provider links a made-up calendar
   * locally and is unavailable in production. */
  google: { clientId: string; clientSecret: string } | null;
  microsoft: { clientId: string; clientSecret: string } | null;
  /** Off in tests: places are not looked up, so no test calls another service. */
  postcodeLookup: boolean;
  /** Off only in tests that are not about rate limits. */
  rateLimitEnabled: boolean;
  /** Off in tests: no scheduled job is registered. */
  schedulerEnabled: boolean;
}

export const repoRoot = path.resolve(import.meta.dirname, "../../..");

/** Loads the repo-root .env if there is one. Real environment variables win. */
export function loadRootEnv(): void {
  const file = path.join(repoRoot, ".env");
  if (existsSync(file)) process.loadEnvFile(file);
}

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set. Copy .env.example to .env and fill it in.`);
  return value;
}

function optional(name: string): string | null {
  return process.env[name]?.trim() || null;
}

function oauthApp(prefix: string): { clientId: string; clientSecret: string } | null {
  const clientId = optional(`${prefix}_CLIENT_ID`);
  const clientSecret = optional(`${prefix}_CLIENT_SECRET`);
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function loadConfig(): AppConfig {
  const isProduction = process.env.NODE_ENV === "production";
  const secret = required("JWT_SECRET");
  if (secret.length < 32) throw new Error("JWT_SECRET must be at least 32 characters long.");
  const turnstileSecret = optional("TURNSTILE_SECRET_KEY");
  if (isProduction && !turnstileSecret) throw new Error("TURNSTILE_SECRET_KEY is required.");

  const stripeSecretKey = optional("STRIPE_SECRET_KEY");
  if (isProduction && !stripeSecretKey) throw new Error("STRIPE_SECRET_KEY is required.");
  if (isProduction && !optional("STRIPE_WEBHOOK_SECRET")) {
    throw new Error("STRIPE_WEBHOOK_SECRET is required.");
  }
  if (!isProduction && stripeSecretKey && !stripeSecretKey.startsWith("sk_test_")) {
    throw new Error("Use a Stripe test key (sk_test_…) outside production.");
  }

  for (const name of ["DAILY_API_KEY", "DAILY_WEBHOOK_SECRET"]) {
    if (isProduction && !optional(name)) throw new Error(`${name} is required.`);
  }

  const localWeb = "http://localhost:8031";
  const storage = process.env.STORAGE_DIR?.trim() || "./storage";
  return {
    isProduction,
    port: Number(process.env.API_PORT ?? 8131),
    webOrigins: (isProduction ? required("WEB_ORIGIN") : (process.env.WEB_ORIGIN ?? localWeb))
      .split(",")
      .map((origin) => origin.trim().replace(/\/$/, ""))
      .filter(Boolean),
    publicUrl: (isProduction
      ? required("PUBLIC_URL")
      : (process.env.PUBLIC_URL ?? localWeb)
    ).replace(/\/$/, ""),
    databaseUrl: required("DATABASE_URL"),
    redisUrl: required("REDIS_URL"),
    jwtSecret: new TextEncoder().encode(secret),
    accessTokenSeconds: 15 * 60,
    refreshTokenDays: 30,
    inviteDays: 7,
    passwordResetMinutes: 60,
    storageDir: path.isAbsolute(storage) ? storage : path.resolve(repoRoot, storage),
    mailFrom: process.env.MAIL_FROM?.trim() || "Get A Lawyer <hello@getalawyer.example>",
    sraApiKey: optional("SRA_API_KEY"),
    turnstileSecret,
    stripeSecretKey,
    stripePublishableKey: optional("STRIPE_PUBLISHABLE_KEY"),
    stripeWebhookSecret: optional("STRIPE_WEBHOOK_SECRET"),
    dailyApiKey: optional("DAILY_API_KEY"),
    dailyWebhookSecret: optional("DAILY_WEBHOOK_SECRET"),
    vapidPublicKey: optional("VAPID_PUBLIC_KEY"),
    vapidPrivateKey: optional("VAPID_PRIVATE_KEY"),
    google: oauthApp("GOOGLE"),
    microsoft: oauthApp("MICROSOFT"),
    postcodeLookup: true,
    rateLimitEnabled: true,
    schedulerEnabled: true,
  };
}
