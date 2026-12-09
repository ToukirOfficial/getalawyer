import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cookieValue,
  cookies,
  createTestApp,
  emailedToken,
  type Firm,
  ORIGIN,
  PASSWORD,
  signUpFirm,
  type TestApp,
} from "./app.js";

let t: TestApp;
let firm: Firm;

beforeAll(async () => {
  t = await createTestApp();
  firm = await signUpFirm(t, "500001");
});
afterAll(() => t.close());

const login = (browser = t.browser(), password = PASSWORD) =>
  browser.post("/api/auth/login").set("Origin", ORIGIN).send({ email: firm.ownerEmail, password });

describe("login", () => {
  it("refuses a wrong password and an unknown email the same way", async () => {
    const wrong = await login(t.browser(), "not the password").expect(401);
    const unknown = await t
      .browser()
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: "nobody@example.test", password: PASSWORD })
      .expect(401);
    expect((wrong.body as { message: string }).message).toBe(
      (unknown.body as { message: string }).message,
    );
  });

  it("sets httpOnly cookies and never returns a token or hash in the body", async () => {
    const browser = t.browser();
    const res = await login(browser).expect(200);
    const set = cookies(res);
    expect(set.gal_access).toMatch(/HttpOnly/i);
    expect(set.gal_access).toMatch(/SameSite=Lax/i);
    expect(set.gal_refresh).toMatch(/HttpOnly/i);
    expect(set.gal_refresh).toMatch(/Path=\/api\/auth/);
    expect(res.body).toEqual({ area: "portal" });
    const me = await browser.get("/api/auth/me").expect(200);
    expect(me.body).toMatchObject({ email: firm.ownerEmail, role: "owner", area: "portal" });
    expect(JSON.stringify(me.body)).not.toMatch(/password|hash|token/i);
  });

  it("needs a login for private endpoints", async () => {
    await t.browser().get("/api/auth/me").expect(401);
    await t.browser().get("/api/portal/members").expect(401);
  });

  it("refuses a disabled account", async () => {
    const other = await signUpFirm(t, "500002");
    await t.db.user.update({ where: { email: other.ownerEmail }, data: { status: "disabled" } });
    await other.owner.get("/api/auth/me").expect(401);
    await t
      .browser()
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: other.ownerEmail, password: PASSWORD })
      .expect(401);
  });

  it("refuses a write from another website", async () => {
    await t
      .browser()
      .post("/api/auth/login")
      .set("Origin", "https://evil.example")
      .send({ email: firm.ownerEmail, password: PASSWORD })
      .expect(403);
  });
});

describe("refresh", () => {
  it("gives a new pair and the old refresh token stops working", async () => {
    const browser = t.browser();
    const first = cookieValue(cookies(await login(browser).expect(200)).gal_refresh);
    const res = await browser.post("/api/auth/refresh").set("Origin", ORIGIN).expect(200);
    const second = cookieValue(cookies(res).gal_refresh);
    expect(second).not.toBe(first);
    await browser.get("/api/auth/me").expect(200);

    // The old token, replayed straight away by another tab: refused, but the login survives.
    await request(t.app.getHttpServer())
      .post("/api/auth/refresh")
      .set("Origin", ORIGIN)
      .set("Cookie", `gal_refresh=${first}`)
      .expect(401);
    await browser.get("/api/auth/me").expect(200);
  });

  it("ends the whole login when an old refresh token is used later", async () => {
    const browser = t.browser();
    const first = cookieValue(cookies(await login(browser).expect(200)).gal_refresh);
    await browser.post("/api/auth/refresh").set("Origin", ORIGIN).expect(200);
    await t.db.session.updateMany({
      where: { replacedAt: { not: null } },
      data: { replacedAt: new Date(Date.now() - 60_000) },
    });
    await request(t.app.getHttpServer())
      .post("/api/auth/refresh")
      .set("Origin", ORIGIN)
      .set("Cookie", `gal_refresh=${first}`)
      .expect(401);
    // The thief and the real person are both logged out.
    await browser.get("/api/auth/me").expect(401);
    await browser.post("/api/auth/refresh").set("Origin", ORIGIN).expect(401);
  });

  it("refuses a missing or made-up refresh token", async () => {
    await t.browser().post("/api/auth/refresh").set("Origin", ORIGIN).expect(401);
    await request(t.app.getHttpServer())
      .post("/api/auth/refresh")
      .set("Origin", ORIGIN)
      .set("Cookie", "gal_refresh=made-up-token")
      .expect(401);
  });
});

describe("logout", () => {
  it("ends the session at once", async () => {
    const browser = t.browser();
    const res = await login(browser).expect(200);
    const access = cookieValue(cookies(res).gal_access);
    const refresh = cookieValue(cookies(res).gal_refresh);
    await browser.post("/api/auth/logout").set("Origin", ORIGIN).expect(204);
    await browser.get("/api/auth/me").expect(401);
    // Copies of the old cookies are useless too.
    await request(t.app.getHttpServer())
      .get("/api/auth/me")
      .set("Cookie", `gal_access=${access}`)
      .expect(401);
    await request(t.app.getHttpServer())
      .post("/api/auth/refresh")
      .set("Origin", ORIGIN)
      .set("Cookie", `gal_refresh=${refresh}`)
      .expect(401);
  });
});

describe("password reset", () => {
  it("emails a one-time link, changes the password and ends other logins", async () => {
    const other = await signUpFirm(t, "500003");
    await t
      .browser()
      .post("/api/auth/forgot")
      .set("Origin", ORIGIN)
      .send({ email: other.ownerEmail })
      .expect(204);
    const token = await emailedToken(t, other.ownerEmail, /\/portal\/reset\/([\w-]+)/);
    const newPassword = "a brand new password";
    await t
      .browser()
      .post("/api/auth/reset")
      .set("Origin", ORIGIN)
      .send({ token, password: newPassword })
      .expect(204);

    await other.owner.get("/api/auth/me").expect(401);
    const fresh = t.browser();
    await fresh
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: other.ownerEmail, password: PASSWORD })
      .expect(401);
    await fresh
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: other.ownerEmail, password: newPassword })
      .expect(200);
    // The link works once.
    await t
      .browser()
      .post("/api/auth/reset")
      .set("Origin", ORIGIN)
      .send({ token, password: "yet another password" })
      .expect(400);
  });

  it("answers the same for an unknown email and sends nothing", async () => {
    const before = await t.db.message.count();
    await t
      .browser()
      .post("/api/auth/forgot")
      .set("Origin", ORIGIN)
      .send({ email: "nobody@example.test" })
      .expect(204);
    expect(await t.db.message.count()).toBe(before);
  });
});

describe("firm sign-up", () => {
  const body = {
    firmName: "Another Firm",
    ownerName: "Olga Owner",
    phone: "020 7946 0123",
    password: PASSWORD,
    acceptTerms: true,
  };
  const signUp = (extra: object) =>
    t
      .browser()
      .post("/api/firms/signup")
      .set("Origin", ORIGIN)
      .send({ ...body, ...extra });

  it("stops when the SRA number is unknown or not authorised", async () => {
    const unknown = await signUp({ regulatorNumber: "999999", email: "a@example.test" }).expect(
      422,
    );
    expect((unknown.body as { fields: { field: string }[] }).fields[0]?.field).toBe(
      "regulatorNumber",
    );
    await signUp({ regulatorNumber: "500009", email: "b@example.test" }).expect(422);
    expect(
      await t.db.user.count({ where: { email: { in: ["a@example.test", "b@example.test"] } } }),
    ).toBe(0);
  });

  it("refuses a firm or email that already has an account", async () => {
    await signUp({ regulatorNumber: "500001", email: "c@example.test" }).expect(409);
    await signUp({ regulatorNumber: "500004", email: firm.ownerEmail }).expect(409);
  });

  it("records consent with version and IP, and writes the audit log", async () => {
    const consents = await t.db.consent.findMany({ where: { firmId: firm.firmId } });
    expect(consents.map((c) => c.documentKey).sort()).toEqual(["firm_terms", "privacy"]);
    expect(consents.every((c) => c.version && c.ip)).toBe(true);
    const log = await t.db.auditLog.findFirst({
      where: { firmId: firm.firmId, action: "firm.signed_up" },
    });
    expect(log).not.toBeNull();
  });

  it("does nothing for a bot that fills the hidden field", async () => {
    await signUp({
      regulatorNumber: "500005",
      email: "bot@example.test",
      website: "http://spam",
    }).expect(201);
    expect(await t.db.user.findUnique({ where: { email: "bot@example.test" } })).toBeNull();
  });
});
