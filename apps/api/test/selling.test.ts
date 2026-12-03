import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SETTINGS, type Settings } from "@gal/shared";
import {
  addMember,
  type Browser,
  createTestApp,
  type Firm,
  type Joined,
  ORIGIN,
  platformUser,
  signUpFirm,
  type TestApp,
} from "./app.js";

let t: TestApp;
let firm: Firm;
let other: Firm;
let firmAdmin: Joined;
let lawyer: Joined;
let secondLawyer: Joined;
let admin: Browser;
let support: Browser;
let areaId: string;
let lawyerId: string;
let secondLawyerId: string;
let otherLawyerId: string;
let firmSlug: string;

const send = (who: Browser, method: "post" | "put" | "patch" | "delete", path: string) =>
  who[method](path).set("Origin", ORIGIN);

const lawyerIdOf = async (member: Joined) =>
  (await t.db.lawyerProfile.findFirstOrThrow({ where: { memberId: member.memberId } })).id;

const service = (over: object = {}) => ({
  name: "First consultation",
  areaId,
  description: "Thirty minutes to go through your situation.",
  durationMinutes: 30,
  modes: ["video"],
  priceType: "paid",
  pricePence: 6000,
  lawyerIds: [lawyerId],
  included: "A 30-minute call.",
  ...over,
});

const DEFAULTS = Object.fromEntries(
  Object.entries(SETTINGS).map(([key, setting]) => [key, setting.default]),
) as Settings;

beforeAll(async () => {
  t = await createTestApp();
  firm = await signUpFirm(t, "500001");
  other = await signUpFirm(t, "500002");
  firmAdmin = await addMember(t, firm, "firm_admin");
  lawyer = await addMember(t, firm, "lawyer");
  secondLawyer = await addMember(t, firm, "lawyer");
  const otherLawyer = await addMember(t, other, "lawyer");
  admin = await platformUser(t, "admin");
  support = await platformUser(t, "support");
  lawyerId = await lawyerIdOf(lawyer);
  secondLawyerId = await lawyerIdOf(secondLawyer);
  otherLawyerId = await lawyerIdOf(otherLawyer);
  areaId = (await t.db.areaOfLaw.findFirstOrThrow({ where: { slug: "immigration" } })).id;
  // Both firms cover immigration; only the first is approved, with approved lawyers.
  await t.db.firmArea.createMany({
    data: [firm.firmId, other.firmId].map((firmId) => ({ firmId, areaId })),
  });
  await t.db.firm.update({ where: { id: firm.firmId }, data: { status: "approved" } });
  await t.db.lawyerProfile.updateMany({
    where: { firmId: firm.firmId },
    data: { status: "approved" },
  });
  firmSlug = (await t.db.firm.findUniqueOrThrow({ where: { id: firm.firmId } })).slug;
});
afterAll(() => t.close());

describe("services", () => {
  it("can be created by the owner and the firm admin, never by a lawyer", async () => {
    await send(firm.owner, "post", "/api/portal/services").send(service()).expect(201);
    await send(firmAdmin.browser, "post", "/api/portal/services")
      .send(service({ name: "Second" }))
      .expect(201);
    await send(lawyer.browser, "post", "/api/portal/services").send(service()).expect(403);
    await send(lawyer.browser, "put", "/api/portal/talk-now-prices").send({}).expect(403);
    await send(lawyer.browser, "patch", "/api/portal/booking-settings").send({}).expect(403);
  });

  it("cannot be read or changed by another firm", async () => {
    const mine = await firm.owner.get("/api/portal/services").expect(200);
    const id = (mine.body as { services: { id: string }[] }).services[0]!.id;
    const theirs = await other.owner.get("/api/portal/services").expect(200);
    expect((theirs.body as { services: unknown[] }).services).toEqual([]);
    await send(other.owner, "put", `/api/portal/services/${id}`)
      .send(service({ lawyerIds: [otherLawyerId] }))
      .expect(404);
    // Reordering with another firm's id changes nothing.
    await send(other.owner, "put", "/api/portal/services/order")
      .send({ ids: [id] })
      .expect(204);
    const row = await t.db.service.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ firmId: firm.firmId, sortOrder: 1 });
  });

  it("refuses a lawyer from another firm, a blocked area and an area the firm does not cover", async () => {
    await send(firm.owner, "post", "/api/portal/services")
      .send(service({ lawyerIds: [lawyerId, otherLawyerId] }))
      .expect(400);
    const family = await t.db.areaOfLaw.findFirstOrThrow({ where: { slug: "family" } });
    const blocked = await t.db.areaOfLaw.findFirstOrThrow({ where: { slug: "personal-injury" } });
    for (const id of [family.id, blocked.id]) {
      await send(firm.owner, "post", "/api/portal/services")
        .send(service({ areaId: id }))
        .expect(400);
    }
  });

  it.each([
    ["a price above the platform maximum", { pricePence: 50_001 }, 422],
    ["a paid service at £0", { pricePence: 0 }, 422],
    ["a free service with a price", { priceType: "free", pricePence: 100 }, 422],
    ["a free service at £0", { priceType: "free", pricePence: 0 }, 201],
    ["a deposit equal to the price", { priceType: "deposit", depositPence: 6000 }, 422],
    ["a deposit of £0", { priceType: "deposit", depositPence: 0 }, 422],
    ["a deposit below the price", { priceType: "deposit", depositPence: 2000 }, 201],
    ["a deposit on a paid service", { depositPence: 2000 }, 422],
    ["a duration off the 15-minute steps", { durationMinutes: 40 }, 422],
    ["a duration over two hours", { durationMinutes: 135 }, 422],
    ["a price at the platform maximum", { pricePence: 50_000 }, 201],
  ])("%s → %i", async (_name, over, status) => {
    await send(firm.owner, "post", "/api/portal/services").send(service(over)).expect(status);
  });

  it("checks talk-now prices against the limits only when the block is on", async () => {
    const prices = (over: object[]) => ({
      prices: [15, 30, 60].map((minutes, i) => ({
        minutes,
        enabled: true,
        pricePence: 3000,
        ...over[i],
      })),
    });
    await send(firm.owner, "put", "/api/portal/talk-now-prices")
      .send(prices([{}, {}, { pricePence: 60_000 }]))
      .expect(422);
    await send(firm.owner, "put", "/api/portal/talk-now-prices")
      .send(prices([{ pricePence: 0 }, {}, {}]))
      .expect(422);
    const saved = await send(firm.owner, "put", "/api/portal/talk-now-prices")
      .send(prices([{}, {}, { enabled: false, pricePence: 60_000 }]))
      .expect(200);
    expect((saved.body as { prices: { enabled: boolean }[] }).prices.map((p) => p.enabled)).toEqual(
      [true, true, false],
    );
  });

  it("keeps booking settings inside the PRD's limits", async () => {
    const settings = { cutoffHours: 24, bufferMinutes: 15, windowDays: 30, minNoticeHours: 4 };
    await send(firm.owner, "patch", "/api/portal/booking-settings").send(settings).expect(200);
    for (const bad of [{ cutoffHours: 1 }, { cutoffHours: 49 }, { windowDays: 0 }]) {
      await send(firm.owner, "patch", "/api/portal/booking-settings")
        .send({ ...settings, ...bad })
        .expect(422);
    }
    const row = await t.db.firm.findUniqueOrThrow({ where: { id: firm.firmId } });
    expect(row).toMatchObject({ bufferMinutes: 15, windowDays: 30, minNoticeMinutes: 240 });
    const untouched = await t.db.firm.findUniqueOrThrow({ where: { id: other.firmId } });
    expect(untouched).toMatchObject({ bufferMinutes: 0, windowDays: 60, minNoticeMinutes: 120 });
  });
});

describe("platform settings", () => {
  it("can be read by support but changed only by a platform admin", async () => {
    const read = await support.get("/api/admin/settings").expect(200);
    expect(read.body).toEqual(DEFAULTS);
    await send(support, "put", "/api/admin/settings").send(DEFAULTS).expect(403);
    await send(firm.owner, "put", "/api/admin/settings").send(DEFAULTS).expect(403);
    await send(admin, "put", "/api/admin/settings")
      .send({ ...DEFAULTS, priceMinPence: 60_000 })
      .expect(400);
    await send(admin, "put", "/api/admin/settings")
      .send({ ...DEFAULTS, feePercent: 51 })
      .expect(422);
  });

  it("changes the price a firm may set, and is written to the audit log", async () => {
    await send(admin, "put", "/api/admin/settings")
      .send({ ...DEFAULTS, priceMaxPence: 5000 })
      .expect(200);
    await send(firm.owner, "post", "/api/portal/services").send(service()).expect(422);
    await send(admin, "put", "/api/admin/settings").send(DEFAULTS).expect(200);
    await send(firm.owner, "post", "/api/portal/services")
      .send(service({ name: "After the limit went back" }))
      .expect(201);
    const logged = await t.db.auditLog.count({ where: { action: "settings.updated" } });
    expect(logged).toBe(2);
  });
});

describe("availability", () => {
  const week = { hours: [{ weekday: 0, start: "09:00", end: "17:00" }] };

  it("lets a lawyer change their own hours only", async () => {
    await send(lawyer.browser, "put", `/api/portal/lawyers/${lawyerId}/hours`)
      .send(week)
      .expect(200);
    await send(lawyer.browser, "put", `/api/portal/lawyers/${secondLawyerId}/hours`)
      .send(week)
      .expect(403);
    await lawyer.browser.get(`/api/portal/lawyers/${secondLawyerId}/availability`).expect(403);
    await send(lawyer.browser, "post", `/api/portal/lawyers/${secondLawyerId}/time-off`)
      .send({ from: "2099-01-01", to: "2099-01-02" })
      .expect(403);
    const list = await lawyer.browser.get("/api/portal/lawyers").expect(200);
    expect((list.body as { id: string }[]).map((l) => l.id)).toEqual([lawyerId]);
  });

  it("lets the owner and firm admin change any lawyer in their firm, but no other firm's", async () => {
    await send(firm.owner, "put", `/api/portal/lawyers/${secondLawyerId}/hours`)
      .send(week)
      .expect(200);
    await send(firmAdmin.browser, "put", `/api/portal/lawyers/${secondLawyerId}/hours`)
      .send(week)
      .expect(200);
    await send(firm.owner, "put", `/api/portal/lawyers/${otherLawyerId}/hours`)
      .send(week)
      .expect(404);
    await firm.owner.get(`/api/portal/lawyers/${otherLawyerId}/availability`).expect(404);
    await send(firm.owner, "post", `/api/portal/lawyers/${otherLawyerId}/time-off`)
      .send({ from: "2099-01-01", to: "2099-01-02" })
      .expect(404);
    expect(await t.db.workingHours.count({ where: { lawyerId: otherLawyerId } })).toBe(0);
  });

  it("refuses overlapping blocks, a backwards block and times off the quarter hour", async () => {
    const bad = [
      [
        { weekday: 0, start: "09:00", end: "12:00" },
        { weekday: 0, start: "11:00", end: "14:00" },
      ],
      [{ weekday: 0, start: "12:00", end: "09:00" }],
      [{ weekday: 0, start: "09:10", end: "12:00" }],
      [{ weekday: 7, start: "09:00", end: "12:00" }],
    ];
    for (const hours of bad) {
      await send(firm.owner, "put", `/api/portal/lawyers/${lawyerId}/hours`)
        .send({ hours })
        .expect(422);
    }
  });

  it("stores time off as whole UK days and removes only the lawyer's own", async () => {
    const added = await send(firm.owner, "post", `/api/portal/lawyers/${lawyerId}/time-off`)
      .send({ from: "2099-07-01", to: "2099-07-03", note: "Holiday" })
      .expect(201);
    const [off] = (added.body as { timeOff: { id: string; from: string; to: string }[] }).timeOff;
    expect(off).toMatchObject({ from: "2099-07-01", to: "2099-07-03" });
    const row = await t.db.timeOff.findUniqueOrThrow({ where: { id: off!.id } });
    // July is summer time: UK midnight is 23:00 UTC the day before.
    expect(row.startsAt.toISOString()).toBe("2099-06-30T23:00:00.000Z");
    expect(row.endsAt.toISOString()).toBe("2099-07-03T23:00:00.000Z");
    // Asking through another lawyer's address leaves it alone.
    await send(firm.owner, "delete", `/api/portal/lawyers/${secondLawyerId}/time-off/${off!.id}`)
      .send()
      .expect(200);
    expect(await t.db.timeOff.count({ where: { id: off!.id } })).toBe(1);
    await send(other.owner, "delete", `/api/portal/lawyers/${lawyerId}/time-off/${off!.id}`)
      .send()
      .expect(404);
    await send(lawyer.browser, "delete", `/api/portal/lawyers/${lawyerId}/time-off/${off!.id}`)
      .send()
      .expect(200);
    expect(await t.db.timeOff.count({ where: { id: off!.id } })).toBe(0);
  });
});

describe("public site", () => {
  it("lists approved firms only, with public fields only", async () => {
    const list = await t.browser().get("/api/public/directory").expect(200);
    const firms = (list.body as { firms: Record<string, unknown>[] }).firms;
    expect(firms.map((f) => f.slug)).toEqual([firmSlug]);
    expect(firms[0]).not.toHaveProperty("id");
    expect(JSON.stringify(list.body)).not.toMatch(/stripe|cardLast4|sraData|@example\.test/);

    const page = await t.browser().get(`/api/public/firms/${firmSlug}`).expect(200);
    expect(JSON.stringify(page.body)).not.toMatch(/stripe|cardLast4|sraData|@example\.test/);
    const otherSlug = (await t.db.firm.findUniqueOrThrow({ where: { id: other.firmId } })).slug;
    await t.browser().get(`/api/public/firms/${otherSlug}`).expect(404);
    await t.browser().get(`/api/public/lawyers/${otherLawyerId}`).expect(404);
    await t.browser().get(`/api/public/lawyers/${lawyerId}`).expect(200);
  });

  it("hides hidden services and lawyers who are not approved", async () => {
    const created = await send(firm.owner, "post", "/api/portal/services")
      .send(service({ name: "Hidden one", hidden: true }))
      .expect(201);
    const hiddenId = (created.body as { id: string }).id;
    await t.db.lawyerProfile.update({
      where: { id: secondLawyerId },
      data: { status: "suspended" },
    });
    const page = await t.browser().get(`/api/public/firms/${firmSlug}`).expect(200);
    const body = page.body as { services: { id: string }[]; lawyers: { id: string }[] };
    expect(body.services.map((s) => s.id)).not.toContain(hiddenId);
    expect(body.lawyers.map((l) => l.id)).toEqual([lawyerId]);
    await t.browser().get(`/api/public/lawyers/${secondLawyerId}`).expect(404);
    await t
      .browser()
      .get(`/api/public/firms/${firmSlug}/slots`)
      .query({ serviceId: hiddenId })
      .expect(404);
  });

  it("offers slots from working hours and the firm's booking settings", async () => {
    await send(firm.owner, "patch", "/api/portal/booking-settings")
      .send({ cutoffHours: 24, bufferMinutes: 0, windowDays: 60, minNoticeHours: 0 })
      .expect(200);
    await send(firm.owner, "put", `/api/portal/lawyers/${lawyerId}/hours`)
      .send({
        hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: "09:00", end: "10:00" })),
      })
      .expect(200);
    const services = await firm.owner.get("/api/portal/services").expect(200);
    const serviceId = (services.body as { services: { id: string; hidden: boolean }[] })
      .services[0]!.id;
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const ask = (query: object) =>
      t
        .browser()
        .get(`/api/public/firms/${firmSlug}/slots`)
        .query({ serviceId, ...query });

    const day = await ask({ from: tomorrow, days: 1 }).expect(200);
    const slots = day.body as { start: string; end: string; lawyerId: string }[];
    // A 30-minute service in a one-hour day: 09:00, 09:15 and 09:30.
    expect(slots).toHaveLength(3);
    expect(slots.every((slot) => slot.lawyerId === lawyerId)).toBe(true);

    await send(firm.owner, "post", `/api/portal/lawyers/${lawyerId}/time-off`)
      .send({ from: tomorrow, to: tomorrow })
      .expect(201);
    expect((await ask({ from: tomorrow, days: 1 }).expect(200)).body).toEqual([]);
    await ask({ from: tomorrow, days: 1, lawyerId: otherLawyerId }).expect(404);
    await ask({ days: 15 }).expect(422);
  });
});
