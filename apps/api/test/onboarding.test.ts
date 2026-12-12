import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addMember,
  type Browser,
  createTestApp,
  type Firm,
  type Joined,
  ORIGIN,
  PDF,
  platformUser,
  signUpFirm,
  tickChecks,
  type TestApp,
} from "./app.js";

let t: TestApp;
let firm: Firm;
let other: Firm;
let firmAdmin: Joined;
let lawyer: Joined;
let admin: Browser;
let support: Browser;

const post = (who: Browser, path: string, body: object = {}) =>
  who.post(path).set("Origin", ORIGIN).send(body);
const put = (who: Browser, path: string, body: object) =>
  who.put(path).set("Origin", ORIGIN).send(body);

const uploadInsurance = (who: Browser) =>
  who
    .post("/api/portal/documents")
    .set("Origin", ORIGIN)
    .field("type", "insurance")
    .field("expiresOn", "2099-01-31")
    .attach("file", PDF, "insurance.pdf");

/** Takes a new firm through every set-up step except sending it for review. */
async function setUp(target: Firm): Promise<void> {
  const area = await t.db.areaOfLaw.findFirstOrThrow({ where: { slug: "immigration" } });
  await target.owner
    .put("/api/portal/firm/profile")
    .set("Origin", ORIGIN)
    .field("about", "We help people with visas and family matters across the city.")
    .field("phone", "07700 900123")
    .field("languages", JSON.stringify(["English"]))
    .expect(200);
  await put(target.owner, "/api/portal/firm/offices", {
    offices: [{ line1: "1 High Street", town: "London", postcode: "ec1a1bb" }],
    areaIds: [area.id],
  }).expect(200);
  await uploadInsurance(target.owner).expect(201);
  await post(target.owner, "/api/portal/legal/accept").expect(204);
  await post(target.owner, "/api/portal/billing/card/confirm", {
    setupIntentId: "seti_standin",
  }).expect(200);
  await post(target.owner, "/api/portal/payouts/start").expect(200);
  await post(target.owner, "/api/portal/payouts/refresh").expect(200);
}

beforeAll(async () => {
  t = await createTestApp();
  firm = await signUpFirm(t, "500001");
  other = await signUpFirm(t, "500002");
  firmAdmin = await addMember(t, firm, "firm_admin");
  lawyer = await addMember(t, firm, "lawyer");
  admin = await platformUser(t, "admin");
  support = await platformUser(t, "support");
});
afterAll(() => t.close());

describe("firm set-up", () => {
  it("cannot be sent for review until every step is done", async () => {
    const state = await firm.owner.get("/api/portal/onboarding").expect(200);
    expect(state.body).toMatchObject({ status: "draft", canSubmit: false });
    await post(firm.owner, "/api/portal/onboarding/submit").expect(422);
  });

  it("keeps money and agreements for the owner", async () => {
    for (const who of [firmAdmin.browser, lawyer.browser]) {
      await post(who, "/api/portal/legal/accept").expect(403);
      await post(who, "/api/portal/payouts/start").expect(403);
      await post(who, "/api/portal/billing/card/setup").expect(403);
      await post(who, "/api/portal/billing/card/confirm", { setupIntentId: "seti_x" }).expect(403);
      await post(who, "/api/portal/onboarding/submit").expect(403);
    }
  });

  it("lets a lawyer upload only their own certificate, never insurance", async () => {
    await uploadInsurance(lawyer.browser).expect(403);
    const second = await addMember(t, firm, "lawyer");
    const secondProfile = await t.db.lawyerProfile.findFirstOrThrow({
      where: { memberId: second.memberId },
    });
    await lawyer.browser
      .post("/api/portal/documents")
      .set("Origin", ORIGIN)
      .field("type", "practising_certificate")
      .field("expiresOn", "2099-01-31")
      .field("lawyerId", secondProfile.id)
      .attach("file", PDF, "certificate.pdf")
      .expect(403);
    const list = await lawyer.browser.get("/api/portal/documents").expect(200);
    expect((list.body as { lawyer: { id: string } | null }[]).every((d) => d.lawyer)).toBe(true);
  });

  it("stores the postcode in one format and goes to the queue when complete", async () => {
    await setUp(firm);
    const profile = await firm.owner.get("/api/portal/firm").expect(200);
    expect((profile.body as { offices: { postcode: string }[] }).offices[0]?.postcode).toBe(
      "EC1A 1BB",
    );
    const sent = await post(firm.owner, "/api/portal/onboarding/submit").expect(200);
    expect(sent.body).toMatchObject({ status: "pending", canSubmit: false });
    await post(firm.owner, "/api/portal/onboarding/submit").expect(409);
    const queue = await support.get("/api/admin/verification").expect(200);
    expect((queue.body as { firms: { id: string }[] }).firms.map((f) => f.id)).toContain(
      firm.firmId,
    );
  });
});

describe("one firm never touches another's data", () => {
  it("does not change another firm's office through its id", async () => {
    await setUp(other);
    const theirs = await t.db.office.findFirstOrThrow({ where: { firmId: other.firmId } });
    const area = await t.db.areaOfLaw.findFirstOrThrow({ where: { slug: "immigration" } });
    await put(firm.owner, "/api/portal/firm/offices", {
      offices: [{ id: theirs.id, line1: "Taken over", town: "London", postcode: "EC1A 1BB" }],
      areaIds: [area.id],
    }).expect(200);
    const after = await t.db.office.findUniqueOrThrow({ where: { id: theirs.id } });
    expect(after).toMatchObject({ firmId: other.firmId, line1: "1 High Street" });
  });

  it("does not list or open another firm's documents", async () => {
    const theirs = await t.db.document.findFirstOrThrow({ where: { firmId: other.firmId } });
    const list = await firm.owner.get("/api/portal/documents").expect(200);
    expect((list.body as { id: string }[]).map((d) => d.id)).not.toContain(theirs.id);
    await firm.owner.get(`/api/files/${theirs.fileId}`).expect(404);
    await other.owner.get(`/api/files/${theirs.fileId}`).expect(200);
  });

  it("does not accept a certificate for another firm's lawyer", async () => {
    const mine = await t.db.lawyerProfile.findFirstOrThrow({ where: { firmId: firm.firmId } });
    await other.owner
      .post("/api/portal/documents")
      .set("Origin", ORIGIN)
      .field("type", "practising_certificate")
      .field("expiresOn", "2099-01-31")
      .field("lawyerId", mine.id)
      .attach("file", PDF, "certificate.pdf")
      .expect(404);
  });
});

describe("admin verification", () => {
  it("is read-only for support and closed to firms", async () => {
    const paths = [
      `/api/admin/firms/${firm.firmId}/approve`,
      `/api/admin/firms/${firm.firmId}/reject`,
      `/api/admin/firms/${firm.firmId}/suspend`,
      `/api/admin/firms/${firm.firmId}/unsuspend`,
    ];
    for (const path of paths) {
      await post(support, path, { reason: "A good reason" }).expect(403);
      await post(firm.owner, path, { reason: "A good reason" }).expect(403);
    }
    await post(support, "/api/admin/areas", { name: "Tax" }).expect(403);
    await post(support, "/api/admin/legal/terms", {
      title: "Terms",
      body: "A new version of the terms for everyone.",
    }).expect(403);
    await support.get(`/api/admin/firms/${firm.firmId}`).expect(200);
  });

  it("needs every check ticked to approve, and a reason to reject", async () => {
    const refused = await post(admin, `/api/admin/firms/${firm.firmId}/approve`).expect(422);
    expect((refused.body as { message: string }).message).toMatch(/register check/);
    await post(admin, `/api/admin/firms/${firm.firmId}/reject`, { reason: "" }).expect(422);
    await post(admin, `/api/admin/firms/${other.firmId}/approve`).expect(409);
  });

  it("approves, suspends and lifts, and writes each to the audit log", async () => {
    await tickChecks(t, admin, "firm", firm.firmId);
    await post(admin, `/api/admin/firms/${firm.firmId}/approve`).expect(204);
    const approved = await t.db.firm.findUniqueOrThrow({ where: { id: firm.firmId } });
    expect(approved.status).toBe("approved");
    expect(
      await t.db.verificationCheck.count({ where: { firmId: firm.firmId, lawyerId: null } }),
    ).toBe(3);
    const insurance = await t.db.document.findFirstOrThrow({
      where: { firmId: firm.firmId, type: "insurance" },
    });
    expect(insurance.status).toBe("approved");

    await post(admin, `/api/admin/firms/${firm.firmId}/approve`).expect(409);
    await post(admin, `/api/admin/firms/${firm.firmId}/suspend`, {
      reason: "Insurance could not be confirmed",
    }).expect(204);
    await post(admin, `/api/admin/firms/${firm.firmId}/unsuspend`).expect(204);

    const actions = await t.db.auditLog.findMany({
      where: { firmId: firm.firmId, action: { startsWith: "firm." } },
      orderBy: { createdAt: "asc" },
      select: { action: true },
    });
    expect(actions.map((a) => a.action)).toEqual(
      expect.arrayContaining(["firm.submitted", "firm.approved", "firm.suspended"]),
    );
  });

  it("lets a rejected firm fix and resubmit", async () => {
    await post(other.owner, "/api/portal/onboarding/submit").expect(200);
    await post(admin, `/api/admin/firms/${other.firmId}/reject`, {
      reason: "The insurance document is unreadable",
    }).expect(204);
    const state = await other.owner.get("/api/portal/onboarding").expect(200);
    expect(state.body).toMatchObject({
      status: "rejected",
      rejectionReason: "The insurance document is unreadable",
      canSubmit: true,
    });
    await post(other.owner, "/api/portal/onboarding/submit").expect(200);
  });

  it("approves a lawyer only for a platform admin", async () => {
    const profile = await t.db.lawyerProfile.findFirstOrThrow({
      where: { memberId: lawyer.memberId },
    });
    await post(support, `/api/admin/lawyers/${profile.id}/approve`).expect(403);
    await post(firm.owner, `/api/admin/lawyers/${profile.id}/approve`).expect(403);
    await post(admin, `/api/admin/lawyers/${profile.id}/approve`).expect(422);
    await tickChecks(t, admin, "lawyer", profile.id);
    await post(admin, `/api/admin/lawyers/${profile.id}/approve`).expect(204);
    const after = await t.db.lawyerProfile.findUniqueOrThrow({ where: { id: profile.id } });
    expect(after.status).toBe("approved");
  });
});

describe("legal documents", () => {
  it("asks the owner to accept again after a new version", async () => {
    const before = await firm.owner.get("/api/auth/me").expect(200);
    expect((before.body as { firm: { needsLegal: boolean } }).firm.needsLegal).toBe(false);
    await post(admin, "/api/admin/legal/firm_terms", {
      title: "Firm terms",
      body: "Version two of the firm terms, with a changed clause.",
    }).expect(201);
    const after = await firm.owner.get("/api/auth/me").expect(200);
    expect((after.body as { firm: { needsLegal: boolean } }).firm.needsLegal).toBe(true);
    await post(firm.owner, "/api/portal/legal/accept").expect(204);
    const consent = await t.db.consent.findFirst({
      where: { firmId: firm.firmId, documentKey: "firm_terms", version: "2" },
    });
    expect(consent?.ip).toBeTruthy();
    const done = await firm.owner.get("/api/auth/me").expect(200);
    expect((done.body as { firm: { needsLegal: boolean } }).firm.needsLegal).toBe(false);
  });
});

describe("Stripe webhook", () => {
  it("refuses a call without a valid signature", async () => {
    await t
      .browser()
      .post("/api/webhooks/stripe")
      .set("stripe-signature", "t=1,v1=bad")
      .send({ id: "evt_1", type: "account.updated" })
      .expect(400);
  });
});
