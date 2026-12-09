import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addMember,
  type Browser,
  createTestApp,
  emailedToken,
  type Firm,
  ORIGIN,
  platformUser,
  signUpFirm,
  type TestApp,
  unique,
} from "./app.js";

let t: TestApp;
let firm: Firm;
let otherFirm: Firm;
let admin: Browser;
let verifier: Browser;

const post = (who: Browser, url: string, body: object = {}) =>
  who.post(url).set("Origin", ORIGIN).send(body);
const REASON = { reason: "Not on the register" };

/** A completed booking at the firm, made directly: these tests are about who may act on it. */
async function booking(firmId: string) {
  const lawyer = await t.db.lawyerProfile.findFirstOrThrow({ where: { member: { firmId } } });
  const startsAt = new Date(Date.now() - 2 * 86_400_000);
  return t.db.booking.create({
    data: {
      reference: `GAL-T${unique("B")}`,
      firmId,
      lawyerId: lawyer.id,
      type: "scheduled",
      mode: "phone",
      status: "completed",
      source: "marketplace",
      startsAt,
      endsAt: new Date(startsAt.getTime() + 30 * 60_000),
      serviceName: "First consultation",
      clientName: "Chris Client",
      clientEmail: `${unique("client")}@example.test`,
      clientPhone: "07700 900456",
      tokenHash: randomBytes(16).toString("hex"),
      isNewClient: true,
      priceType: "free",
      pricePence: 0,
      chargedPence: 0,
      feeType: "new_client",
      feePence: 2500,
      applicationFeePence: 0,
      invoiceFeePence: 2500,
      feeStatus: "earned",
    },
  });
}

beforeAll(async () => {
  t = await createTestApp();
  firm = await signUpFirm(t, "500003");
  otherFirm = await signUpFirm(t, "500004");
  await addMember(t, firm, "lawyer");
  await addMember(t, otherFirm, "lawyer");
  admin = await platformUser(t, "admin");
  verifier = await platformUser(t, "verifier");
});
afterAll(() => t.close());

describe("read-only firm view and PRD 1.1 (A-18, 5.13)", () => {
  it("a platform verifier cannot open the read-only view of any firm", async () => {
    await post(verifier, `/api/admin/impersonate/${firm.firmId}`).expect(403);
    await post(verifier, `/api/admin/impersonate/${otherFirm.firmId}`).expect(403);
    const me = await verifier.get("/api/auth/me?area=admin").expect(200);
    expect((me.body as { viewing: unknown }).viewing ?? null).toBeNull();
  });

  it("no member of staff can view their own linked firm, but they can view others", async () => {
    for (const role of ["admin", "support"] as const) {
      const staff = await platformUser(t, role, { linkedFirmId: firm.firmId });
      const refused = await post(staff, `/api/admin/impersonate/${firm.firmId}`).expect(403);
      expect((refused.body as { message: string }).message).toMatch(/linked firm/);
      await post(staff, `/api/admin/impersonate/${otherFirm.firmId}`).expect(200);
      await staff.delete("/api/admin/impersonate").set("Origin", ORIGIN).expect(204);
    }
  });
});

describe("the verifier role (A-01, S-24)", () => {
  it("can read the verification queue, firms and lawyers", async () => {
    await verifier.get("/api/admin/verification").expect(200);
    await verifier.get("/api/admin/firms").expect(200);
    await verifier.get("/api/admin/lawyers").expect(200);
  });

  it("is refused bookings, clients, money, disputes, appeals, messages, audit and settings", async () => {
    for (const url of [
      "/api/admin/dashboard",
      "/api/admin/bookings",
      "/api/admin/disputes",
      "/api/admin/appeals",
      "/api/admin/invoices",
      "/api/admin/data-requests",
      "/api/admin/messages",
      "/api/admin/audit",
      "/api/admin/settings",
      "/api/admin/staff",
      "/api/admin/legal",
    ]) {
      const response = await verifier.get(url);
      expect(response.status, url).toBe(403);
    }
    const b = await booking(otherFirm.firmId);
    await post(verifier, `/api/admin/bookings/${b.id}/refund`, { reason: "Wrong booking" }).expect(
      403,
    );
    await post(verifier, "/api/admin/disputes", {
      bookingId: b.id,
      message: "The client says nobody called.",
    }).expect(403);
  });

  it("must accept the declaration before the first check", async () => {
    const fresh = await platformUser(t, "verifier", { declared: false });
    const blocked = await fresh.get("/api/admin/verification").expect(403);
    expect((blocked.body as { message: string }).message).toMatch(/declaration/);
    const me = await fresh.get("/api/auth/me?area=admin").expect(200);
    expect((me.body as { staff: { declarationNeeded: boolean } }).staff.declarationNeeded).toBe(
      true,
    );
    const doc = await fresh.get("/api/admin/declaration").expect(200);
    expect((doc.body as { accepted: boolean }).accepted).toBe(false);
    await post(fresh, "/api/admin/declaration/accept").expect(204);
    await fresh.get("/api/admin/verification").expect(200);
  });

  it("the declaration page is for verifiers only", async () => {
    await admin.get("/api/admin/declaration").expect(403);
  });

  it("every firm and lawyer page a verifier opens is written to the audit log", async () => {
    await verifier.get(`/api/admin/firms/${otherFirm.firmId}`).expect(200);
    const lawyer = await t.db.lawyerProfile.findFirstOrThrow({
      where: { member: { firmId: otherFirm.firmId } },
    });
    await verifier.get(`/api/admin/lawyers/${lawyer.id}`).expect(200);
    const logs = await t.db.auditLog.findMany({
      where: { action: { in: ["verifier.viewed_firm", "verifier.viewed_lawyer"] } },
    });
    expect(logs.map((log) => log.entityId)).toEqual(
      expect.arrayContaining([otherFirm.firmId, lawyer.id]),
    );
    // An admin's views are not logged.
    await admin.get(`/api/admin/firms/${firm.firmId}`).expect(200);
    expect(
      await t.db.auditLog.count({
        where: { action: "verifier.viewed_firm", entityId: firm.firmId },
      }),
    ).toBe(0);
  });
});

describe("staff never act on their linked firm (PRD 5.13)", () => {
  it("refuses verification, document, refund, dispute, appeal and invoice actions", async () => {
    const linkedAdmin = await platformUser(t, "admin", { linkedFirmId: firm.firmId });
    const linkedVerifier = await platformUser(t, "verifier", { linkedFirmId: firm.firmId });
    const lawyer = await t.db.lawyerProfile.findFirstOrThrow({
      where: { member: { firmId: firm.firmId } },
    });
    const certificate = await t.db.document.findFirstOrThrow({ where: { lawyerId: lawyer.id } });
    const b = await booking(firm.firmId);
    const owner = await t.db.firmMember.findFirstOrThrow({
      where: { firmId: firm.firmId, role: "owner" },
    });
    const appeal = await t.db.feeAppeal.create({
      data: {
        bookingId: b.id,
        firmId: firm.firmId,
        note: "Client never came",
        createdById: owner.userId,
      },
    });
    const dispute = await t.db.dispute.create({
      data: { bookingId: b.id, firmId: firm.firmId, openedBy: "client", message: "No call" },
    });
    const invoice = await t.db.invoice.create({
      data: {
        firmId: firm.firmId,
        number: `GAL-209901-${unique("i").slice(-4)}`,
        period: "2099-01",
        totalPence: 2500,
        status: "unpaid",
      },
    });

    for (const who of [linkedAdmin, linkedVerifier]) {
      await post(who, `/api/admin/firms/${firm.firmId}/approve`, {
        registerConfirmed: true,
      }).expect(403);
      await post(who, `/api/admin/firms/${firm.firmId}/reject`, REASON).expect(403);
      await post(who, `/api/admin/firms/${firm.firmId}/suspend`, REASON).expect(403);
      await post(who, `/api/admin/lawyers/${lawyer.id}/approve`).expect(403);
      await post(who, `/api/admin/lawyers/${lawyer.id}/suspend`, REASON).expect(403);
      await post(who, `/api/admin/documents/${certificate.id}/approve`).expect(403);
      await post(who, `/api/admin/documents/${certificate.id}/reject`, REASON).expect(403);
    }
    const linked = [
      post(linkedAdmin, `/api/admin/bookings/${b.id}/refund`, { reason: "Goodwill refund" }),
      post(linkedAdmin, "/api/admin/disputes", {
        bookingId: b.id,
        message: "The client complained.",
      }),
      linkedAdmin
        .patch(`/api/admin/disputes/${dispute.id}`)
        .set("Origin", ORIGIN)
        .send({ status: "waiting" }),
      post(linkedAdmin, `/api/admin/disputes/${dispute.id}/notes`, { body: "Called the firm." }),
      post(linkedAdmin, `/api/admin/appeals/${appeal.id}/decision`, {
        accept: true,
        reason: "Fair appeal",
      }),
      post(linkedAdmin, `/api/admin/invoices/${invoice.id}/retry`),
      post(linkedAdmin, `/api/admin/invoices/${invoice.id}/mark-paid`),
    ];
    const statuses = (await Promise.all(linked)).map((response) => response.status);
    expect(statuses).toEqual(linked.map(() => 403));
    // Nothing changed.
    expect((await t.db.feeAppeal.findUniqueOrThrow({ where: { id: appeal.id } })).status).toBe(
      "pending",
    );
    expect((await t.db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe(
      "unpaid",
    );
    // Another admin can act on the same firm.
    await post(admin, `/api/admin/invoices/${invoice.id}/mark-paid`).expect(200);
  });

  it("a verifier can act on a firm they are not linked to", async () => {
    const lawyer = await t.db.lawyerProfile.findFirstOrThrow({
      where: { member: { firmId: otherFirm.firmId } },
    });
    await post(verifier, `/api/admin/lawyers/${lawyer.id}/reject`, REASON).expect(204);
  });
});

describe("the Staff page (A-23)", () => {
  it("is for the platform admin only", async () => {
    const support = await platformUser(t, "support");
    await support.get("/api/admin/staff").expect(403);
    await post(support, "/api/admin/staff", {
      name: "New Person",
      email: `${unique("s")}@example.test`,
      kind: "support",
    }).expect(403);
  });

  it("adds a verifier with a linked firm, emails a set-password link and audits it", async () => {
    const email = `${unique("verifier")}@example.test`;
    await post(admin, "/api/admin/staff", {
      name: "Vic Verifier",
      email,
      kind: "verifier",
      linkedFirmId: firm.firmId,
    }).expect(204);
    await emailedToken(t, email, /\/portal\/reset\/([\w-]+)/);
    const user = await t.db.user.findUniqueOrThrow({ where: { email } });
    expect(user.platformRole).toBe("verifier");
    expect(user.linkedFirmId).toBe(firm.firmId);
    expect(
      await t.db.auditLog.count({ where: { action: "staff.created", entityId: user.id } }),
    ).toBe(1);
    const list = (await admin.get("/api/admin/staff").expect(200)).body as {
      id: string;
      role: string;
      linkedFirm: { id: string } | null;
    }[];
    expect(list.find((row) => row.id === user.id)).toMatchObject({
      role: "platform_verifier",
      linkedFirm: { id: firm.firmId },
    });

    await post(admin, "/api/admin/staff", { name: "Again", email, kind: "support" }).expect(409);
    await post(admin, "/api/admin/staff", {
      name: "Bad Firm",
      email: `${unique("s")}@example.test`,
      kind: "support",
      linkedFirmId: "0190a6f0-0000-7000-8000-000000000000",
    }).expect(422);

    await admin
      .patch(`/api/admin/staff/${user.id}`)
      .set("Origin", ORIGIN)
      .send({ kind: "support", linkedFirmId: null })
      .expect(204);
    const changed = await t.db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(changed.platformRole).toBe("support");
    expect(changed.linkedFirmId).toBeNull();
    expect(
      await t.db.auditLog.count({ where: { action: "staff.updated", entityId: user.id } }),
    ).toBe(1);
  });

  it("nobody changes their own role or linked firm", async () => {
    const list = (await admin.get("/api/admin/staff").expect(200)).body as {
      id: string;
      isYou: boolean;
    }[];
    const me = list.find((row) => row.isYou);
    expect(me).toBeDefined();
    await admin
      .patch(`/api/admin/staff/${me!.id}`)
      .set("Origin", ORIGIN)
      .send({ kind: "admin", linkedFirmId: firm.firmId })
      .expect(403);
  });
});
