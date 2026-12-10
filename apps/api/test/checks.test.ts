import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AdminFirmDto, PortalVideoCheckDto, RecheckDto } from "@gal/shared";
import { ComplianceService } from "../src/compliance/compliance.service.js";
import { toLondon } from "../src/rules/london-time.js";
import {
  addMember,
  type Browser,
  createTestApp,
  type Firm,
  ORIGIN,
  PASSWORD,
  PDF,
  platformUser,
  signUpFirm,
  type TestApp,
  tickChecks,
  unique,
} from "./app.js";

let t: TestApp;
let firm: Firm;
let admin: Browser;
let support: Browser;
let verifier: Browser;
let verifierId: string;
let solo: Browser;
let soloFirmId: string;

const post = (who: Browser, url: string, body: object = {}) =>
  who.post(url).set("Origin", ORIGIN).send(body);
const detail = async (id: string) =>
  (await admin.get(`/api/admin/firms/${id}`).expect(200)).body as AdminFirmDto;

/** Approved insurance in date, so the nightly job and approval look only at what is tested. */
async function insure(firmId: string) {
  const file = await t.db.storedFile.create({
    data: {
      firmId,
      storageName: unique("file"),
      originalName: "insurance.pdf",
      mime: "application/pdf",
      size: PDF.length,
    },
  });
  await t.db.document.create({
    data: {
      firmId,
      type: "insurance",
      fileId: file.id,
      expiresOn: new Date("2099-12-31"),
      status: "approved",
    },
  });
}

/** A verifier who works every day, all day, so a slot is always free. */
async function workingVerifier(options: { linkedFirmId?: string } = {}) {
  const browser = await platformUser(t, "verifier", options);
  const me = (await browser.get("/api/auth/me").expect(200)).body as { id: string };
  await browser
    .put("/api/admin/availability")
    .set("Origin", ORIGIN)
    .send({
      hours: Array.from({ length: 7 }, (_, weekday) => ({ weekday, start: "00:00", end: "23:45" })),
    })
    .expect(200);
  return { browser, id: me.id };
}

beforeAll(async () => {
  t = await createTestApp();
  firm = await signUpFirm(t, "500005");
  admin = await platformUser(t, "admin");
  support = await platformUser(t, "support");
  ({ browser: verifier, id: verifierId } = await workingVerifier());
  solo = t.browser();
  await solo
    .post("/api/firms/signup")
    .set("Origin", ORIGIN)
    .send({
      accountType: "individual",
      regulator: "sra",
      regulatorNumber: "800002",
      ownerName: "Sam Solo",
      email: `${unique("solo")}@example.test`,
      phone: "07700 900126",
      password: PASSWORD,
      acceptTerms: true,
    })
    .expect(201);
  soloFirmId = ((await solo.get("/api/auth/me").expect(200)).body as { firm: { id: string } }).firm
    .id;
  await insure(firm.firmId);
  await insure(soloFirmId);
  // Both are waiting for review.
  await t.db.firm.updateMany({
    where: { id: { in: [firm.firmId, soloFirmId] } },
    data: { status: "pending", submittedAt: new Date() },
  });
});
afterAll(() => t.close());

describe("the four checks (PRD 5.10, A-03)", () => {
  it("a firm needs register, contact and identity; an individual also needs video", async () => {
    expect((await detail(firm.firmId)).checklist.needed).toEqual([
      "register",
      "contact",
      "identity",
    ]);
    expect((await detail(soloFirmId)).checklist.needed).toEqual([
      "register",
      "contact",
      "identity",
      "video",
    ]);
    expect((await detail(soloFirmId)).checklist.registerTicks.map((tick) => tick.key)).toContain(
      "freelance",
    );
  });

  it("only a platform admin or verifier ticks, and never on their linked firm", async () => {
    const body = { kind: "contact" };
    await post(support, `/api/admin/firms/${firm.firmId}/checks`, body).expect(403);
    await post(firm.owner, `/api/admin/firms/${firm.firmId}/checks`, body).expect(403);
    const linked = await platformUser(t, "verifier", { linkedFirmId: firm.firmId });
    await post(linked, `/api/admin/firms/${firm.firmId}/checks`, body).expect(403);
    await linked
      .delete(`/api/admin/firms/${firm.firmId}/checks/contact`)
      .set("Origin", ORIGIN)
      .expect(403);
  });

  it("the register check needs every item ticked, and identity needs the payout name", async () => {
    const ticks = (await detail(firm.firmId)).checklist.registerTicks.map((tick) => tick.key);
    await post(verifier, `/api/admin/firms/${firm.firmId}/checks`, {
      kind: "register",
      items: ticks.slice(1),
    }).expect(422);
    await post(verifier, `/api/admin/firms/${firm.firmId}/checks`, {
      kind: "identity",
    }).expect(422);
    await post(verifier, `/api/admin/firms/${firm.firmId}/checks`, { kind: "video" }).expect(422);
  });

  it("approval waits for every check, and each tick is audited", async () => {
    const refused = await post(admin, `/api/admin/firms/${firm.firmId}/approve`).expect(422);
    expect((refused.body as { message: string }).message).toMatch(/register check/);
    await tickChecks(t, verifier, "firm", firm.firmId);
    const firmChecks = await detail(firm.firmId);
    expect(firmChecks.checklist.done.map((check) => check.kind).sort()).toEqual([
      "contact",
      "identity",
      "register",
    ]);
    expect(firmChecks.checklist.done.every((check) => check.by === "Platform verifier")).toBe(true);
    expect(
      await t.db.auditLog.count({ where: { firmId: firm.firmId, action: "check.ticked" } }),
    ).toBe(3);
    // Unticking is audited too, and approval waits again.
    await verifier
      .delete(`/api/admin/firms/${firm.firmId}/checks/contact`)
      .set("Origin", ORIGIN)
      .expect(204);
    await post(verifier, `/api/admin/firms/${firm.firmId}/approve`).expect(422);
    await post(verifier, `/api/admin/firms/${firm.firmId}/checks`, { kind: "contact" }).expect(204);
    await post(verifier, `/api/admin/firms/${firm.firmId}/approve`).expect(204);
    // Approved: checks are closed.
    await post(verifier, `/api/admin/firms/${firm.firmId}/checks`, { kind: "contact" }).expect(409);
  });

  it("a firm's lawyer needs register and contact; an individual's lawyer is covered by the account", async () => {
    const joined = await addMember(t, firm, "lawyer");
    const lawyer = await t.db.lawyerProfile.findFirstOrThrow({
      where: { memberId: joined.memberId },
    });
    await post(verifier, `/api/admin/lawyers/${lawyer.id}/approve`).expect(422);
    await tickChecks(t, verifier, "lawyer", lawyer.id);
    await post(verifier, `/api/admin/lawyers/${lawyer.id}/approve`).expect(204);

    const soloLawyer = await t.db.lawyerProfile.findFirstOrThrow({ where: { firmId: soloFirmId } });
    await post(verifier, `/api/admin/lawyers/${soloLawyer.id}/checks`, {
      kind: "contact",
    }).expect(422);
  });
});

describe("the video check for individuals (A-24, P-40)", () => {
  it("is only for the owner of an individual account", async () => {
    await firm.owner.get("/api/portal/video-check").expect(403);
    await verifier.get("/api/portal/video-check").expect(403);
  });

  it("offers free times, never from a verifier linked to the account", async () => {
    const linked = await workingVerifier({ linkedFirmId: soloFirmId });
    // The only free verifier for this account is linked to it: nothing to book.
    await t.db.verifierHours.deleteMany({ where: { userId: verifierId } });
    const none = (await solo.get("/api/portal/video-check").expect(200))
      .body as PortalVideoCheckDto;
    expect(none.slots).toEqual([]);
    expect(none.reason).toMatch(/No verifier/);
    await t.db.verifierHours.deleteMany({ where: { userId: linked.id } });
    await verifier
      .put("/api/admin/availability")
      .set("Origin", ORIGIN)
      .send({
        hours: Array.from({ length: 7 }, (_, weekday) => ({
          weekday,
          start: "00:00",
          end: "23:45",
        })),
      })
      .expect(200);
    const some = (await solo.get("/api/portal/video-check").expect(200))
      .body as PortalVideoCheckDto;
    expect(some.slots.length).toBeGreaterThan(0);
  });

  it("books, emails both sides with a calendar link, and moves once only", async () => {
    const page = (await solo.get("/api/portal/video-check").expect(200))
      .body as PortalVideoCheckDto;
    await post(solo, "/api/portal/video-check", { start: "2020-01-01T10:00:00.000Z" }).expect(422);
    await post(solo, "/api/portal/video-check", { start: page.slots[0]!.start }).expect(200);
    const booked = await t.db.videoCheck.findFirstOrThrow({ where: { firmId: soloFirmId } });
    expect(booked.verifierId).toBe(verifierId);
    const verifierEmail = (await t.db.user.findUniqueOrThrow({ where: { id: verifierId } })).email;
    const sent = await t.db.message.findMany({
      where: { subject: { startsWith: "Video check booked" } },
    });
    expect(sent.map((m) => m.to)).toContain(verifierEmail);
    expect(sent.every((m) => m.body.includes("calendar.ics"))).toBe(true);
    const ics = await solo.get("/api/portal/video-check/calendar.ics").expect(200);
    expect(ics.text).toContain("BEGIN:VCALENDAR");
    await verifier.get(`/api/admin/video-checks/${booked.id}/calendar.ics`).expect(200);

    // Another verifier cannot open it.
    const other = await platformUser(t, "verifier");
    await other.get(`/api/admin/video-checks/${booked.id}/call`).expect(404);

    const again = (await solo.get("/api/portal/video-check").expect(200))
      .body as PortalVideoCheckDto;
    expect(again.current?.canReschedule).toBe(true);
    await post(solo, "/api/portal/video-check", { start: again.slots[3]!.start }).expect(200);
    const moved = (await solo.get("/api/portal/video-check").expect(200))
      .body as PortalVideoCheckDto;
    expect(moved.current?.canReschedule).toBe(false);
    expect(moved.slots).toEqual([]);
    await post(solo, "/api/portal/video-check", { start: again.slots[5]!.start }).expect(409);
  });

  it("the verifier ticks the video check only once the call has started", async () => {
    await post(verifier, `/api/admin/firms/${soloFirmId}/checks`, { kind: "video" }).expect(422);
    await t.db.videoCheck.updateMany({
      where: { firmId: soloFirmId },
      data: { startsAt: new Date(Date.now() - 5 * 60_000), endsAt: new Date(Date.now() + 600_000) },
    });
    const check = await t.db.videoCheck.findFirstOrThrow({ where: { firmId: soloFirmId } });
    const call = await verifier.get(`/api/admin/video-checks/${check.id}/call`).expect(200);
    expect((call.body as { phase: string }).phase).toBe("open");
    await post(verifier, `/api/admin/video-checks/${check.id}/call/join`).expect(200);
    await post(verifier, `/api/admin/firms/${soloFirmId}/checks`, { kind: "video" }).expect(204);
    expect((await t.db.videoCheck.findUniqueOrThrow({ where: { id: check.id } })).status).toBe(
      "done",
    );
  });
});

describe("register re-checks (W10, W11, A-22)", () => {
  let barristerFirmId: string;

  beforeAll(async () => {
    const barrister = t.browser();
    await barrister
      .post("/api/firms/signup")
      .set("Origin", ORIGIN)
      .send({
        accountType: "individual",
        regulator: "bsb",
        regulatorNumber: "BSB77001",
        publicAccess: true,
        ownerName: "Bea Barrister",
        email: `${unique("bsb")}@example.test`,
        phone: "07700 900127",
        password: PASSWORD,
        acceptTerms: true,
      })
      .expect(201);
    barristerFirmId = (
      (await barrister.get("/api/auth/me").expect(200)).body as { firm: { id: string } }
    ).firm.id;
    await insure(barristerFirmId);
    // Approved long ago, with its re-check 20 days overdue.
    await t.db.firm.update({
      where: { id: barristerFirmId },
      data: {
        status: "approved",
        approvedAt: new Date("2026-01-01"),
        recheckDueOn: new Date(Date.now() - 20 * 86_400_000),
      },
    });
  });

  const run = () => t.app.get(ComplianceService).run(toLondon(new Date()).date);
  const task = async (who: Browser) =>
    ((await who.get("/api/admin/rechecks").expect(200)).body as RecheckDto[]).find(
      (row) => row.firm.id === barristerFirmId,
    );

  it("the nightly job creates the task once, and it shows red when 14 days overdue", async () => {
    await run();
    await run();
    expect(await t.db.recheck.count({ where: { firmId: barristerFirmId } })).toBe(1);
    const row = await task(verifier);
    expect(row?.overdue).toBe(true);
    expect(row?.registerTicks.map((tick) => tick.key)).toContain("public_access");
    const dashboard = await admin.get("/api/admin/dashboard").expect(200);
    expect(
      (dashboard.body as { rechecks: { overdue: number } }).rechecks.overdue,
    ).toBeGreaterThanOrEqual(1);
  });

  it("is hidden from staff linked to the firm, who cannot act on it", async () => {
    const linked = await platformUser(t, "verifier", { linkedFirmId: barristerFirmId });
    expect(await task(linked)).toBeUndefined();
    const row = (await task(verifier))!;
    await post(linked, `/api/admin/rechecks/${row.id}/pass`, { items: [] }).expect(403);
    await post(support, `/api/admin/rechecks/${row.id}/pass`, { items: [] }).expect(403);
  });

  it("passing needs every tick and sets the next re-check 90 days on", async () => {
    const row = (await task(verifier))!;
    await post(verifier, `/api/admin/rechecks/${row.id}/pass`, { items: ["name"] }).expect(422);
    await post(verifier, `/api/admin/rechecks/${row.id}/pass`, {
      items: row.registerTicks.map((tick) => tick.key),
    }).expect(204);
    const account = await t.db.firm.findUniqueOrThrow({ where: { id: barristerFirmId } });
    const days = Math.round((account.recheckDueOn!.getTime() - Date.now()) / 86_400_000);
    expect(days).toBeGreaterThanOrEqual(89);
    expect(days).toBeLessThanOrEqual(90);
    expect(await task(verifier)).toBeUndefined();
    await post(verifier, `/api/admin/rechecks/${row.id}/pass`, { items: [] }).expect(409);
  });

  it("failing suspends with the reason, emails the account and logs it", async () => {
    await t.db.firm.update({
      where: { id: barristerFirmId },
      data: { recheckDueOn: new Date(Date.now() - 86_400_000) },
    });
    await run();
    const row = (await task(verifier))!;
    await post(verifier, `/api/admin/rechecks/${row.id}/fail`, {
      reason: "No longer Public Access",
    }).expect(204);
    const account = await t.db.firm.findUniqueOrThrow({ where: { id: barristerFirmId } });
    expect(account.status).toBe("suspended");
    expect(account.suspendedReason).toContain("No longer Public Access");
    expect(
      await t.db.auditLog.count({ where: { firmId: barristerFirmId, action: "recheck.failed" } }),
    ).toBe(1);
    const email = await t.db.message.findFirst({
      where: { firmId: barristerFirmId, subject: { contains: "suspended" } },
    });
    expect(email).not.toBeNull();
  });

  it("an SRA individual no longer freelance on the register is suspended overnight", async () => {
    await t.db.firm.update({
      where: { id: soloFirmId },
      // 700201 is practising but not freelance on the test register.
      data: { status: "approved", regulatorNumber: "700201", sraCheckedAt: null },
    });
    await run();
    const account = await t.db.firm.findUniqueOrThrow({ where: { id: soloFirmId } });
    expect(account.status).toBe("suspended");
    expect(account.suspendedReason).toMatch(/freelance/);
  });
});

describe("re-approval after an expired document (W10)", () => {
  it("a verifier accepts the new document and the suspension lifts", async () => {
    const joined = await addMember(t, firm, "lawyer");
    const lawyer = await t.db.lawyerProfile.findFirstOrThrow({
      where: { memberId: joined.memberId },
    });
    await t.db.lawyerProfile.update({
      where: { id: lawyer.id },
      data: { status: "suspended", autoSuspension: "document" },
    });
    await joined.browser
      .post("/api/portal/documents")
      .set("Origin", ORIGIN)
      .field("type", "practising_certificate")
      .field("expiresOn", "2099-12-31")
      .attach("file", PDF, "certificate.pdf")
      .expect(201);
    const fresh = await t.db.document.findFirstOrThrow({
      where: { lawyerId: lawyer.id, status: "pending" },
      orderBy: { createdAt: "desc" },
    });
    await post(verifier, `/api/admin/documents/${fresh.id}/approve`).expect(204);
    expect((await t.db.lawyerProfile.findUniqueOrThrow({ where: { id: lawyer.id } })).status).toBe(
      "approved",
    );
  });
});
