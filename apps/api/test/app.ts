import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { LEGAL_KEYS } from "@gal/shared";
import request from "supertest";
import { AppModule } from "../src/app.module.js";
import { setupApp } from "../src/app.setup.js";
import { PasswordService } from "../src/auth/password.service.js";
import type { AppConfig } from "../src/config.js";
import { PrismaService } from "../src/prisma/prisma.module.js";
import { testDatabaseUrl } from "./database.js";

export const ORIGIN = "http://localhost:8031";
export const PASSWORD = "correct horse battery";
export type Browser = ReturnType<typeof request.agent>;

export interface TestApp {
  app: NestExpressApplication;
  db: PrismaService;
  browser: () => Browser;
  close: () => Promise<void>;
}

export async function createTestApp(overrides: Partial<AppConfig> = {}): Promise<TestApp> {
  const config: AppConfig = {
    isProduction: false,
    port: 0,
    webOrigins: [ORIGIN],
    publicUrl: ORIGIN,
    databaseUrl: testDatabaseUrl(),
    redisUrl: null,
    jwtSecret: new TextEncoder().encode("test-secret-test-secret-test-secret-1234"),
    accessTokenSeconds: 900,
    refreshTokenDays: 30,
    inviteDays: 7,
    passwordResetMinutes: 60,
    storageDir: mkdtempSync(path.join(tmpdir(), "gal-test-files-")),
    mailFrom: "Get A Lawyer <no-reply@example.test>",
    sraApiKey: null,
    turnstileSecret: null,
    stripeSecretKey: null,
    stripePublishableKey: null,
    stripeWebhookSecret: null,
    dailyApiKey: null,
    vapidPublicKey: null,
    vapidPrivateKey: null,
    dailyWebhookSecret: null,
    google: null,
    microsoft: null,
    postcodeLookup: false,
    rateLimitEnabled: false,
    schedulerEnabled: false,
    ...overrides,
  };
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), {
    logger: false,
    rawBody: true,
  });
  setupApp(app, config);
  await app.init();
  const db = app.get(PrismaService);
  // Each test file starts from an empty database.
  await db.$transaction([
    db.auditLog.deleteMany(),
    db.message.deleteMany(),
    db.consent.deleteMany(),
    db.booking.deleteMany(),
    db.checkout.deleteMany(),
    db.firm.deleteMany(),
    db.user.deleteMany(),
    db.areaOfLaw.deleteMany(),
    db.legalDocument.deleteMany(),
    db.setting.deleteMany(),
    db.webhookEvent.deleteMany(),
    db.dataRequest.deleteMany(),
    db.jobRun.deleteMany(),
    db.impersonation.deleteMany(),
  ]);
  await db.legalDocument.createMany({
    data: LEGAL_KEYS.map((key) => ({
      key,
      version: 1,
      title: key,
      body: `The ${key} document, version one, for tests.`,
    })),
  });
  await db.areaOfLaw.createMany({
    data: [
      { name: "Immigration", slug: "immigration" },
      { name: "Family", slug: "family", crisis: true },
      { name: "Personal injury", slug: "personal-injury", blocked: true },
    ],
  });
  return { app, db, browser: () => request.agent(app.getHttpServer()), close: () => app.close() };
}

let counter = 0;
export function unique(prefix: string): string {
  counter++;
  return `${prefix}${counter}`;
}

export const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(32, 1),
]);
export const PDF = Buffer.from("%PDF-1.4\n%test\n%%EOF\n");

export interface Firm {
  owner: Browser;
  firmId: string;
  ownerEmail: string;
}

/** Signs a firm up through the API with one of the made-up SRA numbers (500001–500006). */
export async function signUpFirm(t: TestApp, sraNumber: string): Promise<Firm> {
  const owner = t.browser();
  const ownerEmail = `${unique("owner")}@example.test`;
  await owner
    .post("/api/firms/signup")
    .set("Origin", ORIGIN)
    .send({
      firmName: `Test Firm ${sraNumber}`,
      regulatorNumber: sraNumber,
      ownerName: "Olga Owner",
      email: ownerEmail,
      phone: "07700 900123",
      password: PASSWORD,
      acceptTerms: true,
    })
    .expect(201);
  const me = await owner.get("/api/auth/me").expect(200);
  return { owner, ownerEmail, firmId: (me.body as { firm: { id: string } }).firm.id };
}

/** The newest email to this address that carries a link matching the pattern. */
export async function emailedToken(t: TestApp, to: string, pattern: RegExp): Promise<string> {
  const messages = await t.db.message.findMany({ where: { to }, orderBy: { createdAt: "desc" } });
  for (const message of messages) {
    const match = message.body.match(pattern);
    if (match?.[1]) return match[1];
  }
  throw new Error(`No matching email for ${to}`);
}

export interface Joined {
  browser: Browser;
  email: string;
  memberId: string;
}

/** Invites a person and accepts the invite in a new browser. */
export async function addMember(
  t: TestApp,
  firm: Firm,
  role: "lawyer" | "firm_admin",
): Promise<Joined> {
  const email = `${unique(role)}@example.test`;
  await firm.owner
    .post("/api/portal/invites")
    .set("Origin", ORIGIN)
    .send({ name: "Pat Person", email, role })
    .expect(204);
  const token = await emailedToken(t, email, /\/portal\/invite\/([\w-]+)/);
  const browser = t.browser();
  const accept = browser
    .post(`/api/invites/${token}`)
    .set("Origin", ORIGIN)
    .field("password", PASSWORD)
    .field("acceptTerms", "true");
  if (role === "lawyer") {
    const area = await t.db.areaOfLaw.findFirstOrThrow({ where: { slug: "immigration" } });
    accept
      .field("regulator", "sra")
      .field("regulatorNumber", "SRA123456")
      .field("areaIds", JSON.stringify([area.id]))
      .field("languages", JSON.stringify(["English"]))
      .field("certificateExpiry", "2099-01-31")
      .attach("photo", PNG, "photo.png")
      .attach("certificate", PDF, "certificate.pdf");
  }
  await accept.expect(200);
  const member = await t.db.firmMember.findFirstOrThrow({ where: { user: { email } } });
  return { browser, email, memberId: member.id };
}

/** Platform staff are created directly: there is no sign-up for them. */
export async function platformUser(
  t: TestApp,
  role: "admin" | "support" | "verifier",
  options: { linkedFirmId?: string; declared?: boolean } = {},
): Promise<Browser> {
  const email = `${unique(role)}@example.test`;
  const user = await t.db.user.create({
    data: {
      email,
      name: `Platform ${role}`,
      passwordHash: await new PasswordService().hash(PASSWORD),
      platformRole: role,
      linkedFirmId: options.linkedFirmId ?? null,
    },
  });
  // A verifier has accepted the declaration unless the test says otherwise (A-25).
  if (role === "verifier" && options.declared !== false) {
    await publishDeclaration(t);
    await t.db.consent.create({
      data: { documentKey: "verifier_declaration", version: "1", userId: user.id, ip: "127.0.0.1" },
    });
  }
  const browser = t.browser();
  await browser
    .post("/api/auth/login")
    .set("Origin", ORIGIN)
    .send({ email, password: PASSWORD })
    .expect(200);
  return browser;
}

export function cookies(response: request.Response): Record<string, string> {
  const header = response.headers["set-cookie"] as unknown as string[] | undefined;
  return Object.fromEntries((header ?? []).map((line) => [line.slice(0, line.indexOf("=")), line]));
}

export function cookieValue(line: string | undefined): string {
  return line?.slice(line.indexOf("=") + 1, line.indexOf(";")) ?? "";
}

/** Version 1 of the verifier declaration, published once per test database. */
export async function publishDeclaration(t: TestApp): Promise<void> {
  await t.db.legalDocument.upsert({
    where: { key_version: { key: "verifier_declaration", version: 1 } },
    update: {},
    create: {
      key: "verifier_declaration",
      version: 1,
      title: "Verifier declaration",
      body: "I will check honestly.",
    },
  });
}

/** Ticks every check a firm or lawyer needs before approval (PRD 5.10), as the given staff. */
export async function tickChecks(
  t: TestApp,
  staff: Browser,
  entity: "firm" | "lawyer",
  id: string,
): Promise<void> {
  if (entity === "firm") {
    // The stand-in for the Stripe-verified payout name.
    await t.db.firm.updateMany({
      where: { id, payoutName: null },
      data: { payoutName: "Olga Owner" },
    });
  }
  const detail = (await staff.get(`/api/admin/${entity}s/${id}`).expect(200)).body as {
    checklist: { needed: string[]; registerTicks: { key: string }[] } | null;
  };
  for (const kind of detail.checklist?.needed ?? []) {
    if (kind === "video") continue;
    await staff
      .post(`/api/admin/${entity}s/${id}/checks`)
      .set("Origin", ORIGIN)
      .send({
        kind,
        items: kind === "register" ? detail.checklist!.registerTicks.map((tick) => tick.key) : [],
      })
      .expect(204);
  }
}
