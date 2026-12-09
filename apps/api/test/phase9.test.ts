import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
let otherFirm: Firm;
let firmAdmin: Joined;
let lawyer: Joined;
let otherLawyer: Joined;
let strangerLawyer: Joined;
let admin: Browser;
let support: Browser;

const lawyerIdOf = async (who: Joined) =>
  (await t.db.lawyerProfile.findFirstOrThrow({ where: { memberId: who.memberId } })).id;

beforeAll(async () => {
  t = await createTestApp();
  firm = await signUpFirm(t, "500001");
  otherFirm = await signUpFirm(t, "500002");
  firmAdmin = await addMember(t, firm, "firm_admin");
  lawyer = await addMember(t, firm, "lawyer");
  otherLawyer = await addMember(t, firm, "lawyer");
  strangerLawyer = await addMember(t, otherFirm, "lawyer");
  admin = await platformUser(t, "admin");
  support = await platformUser(t, "support");
});
afterAll(() => t.close());

describe("read-only view of a firm's portal (A-18)", () => {
  it("only platform staff can start one", async () => {
    await t
      .browser()
      .post(`/api/admin/impersonate/${firm.firmId}`)
      .set("Origin", ORIGIN)
      .expect(401);
    await firm.owner
      .post(`/api/admin/impersonate/${firm.firmId}`)
      .set("Origin", ORIGIN)
      .expect(403);
  });

  it("staff see the portal as the owner, but every write is refused", async () => {
    const staff = await platformUser(t, "support");
    await staff.post(`/api/admin/impersonate/${firm.firmId}`).set("Origin", ORIGIN).expect(200);
    const me = await staff.get("/api/auth/me?area=portal").expect(200);
    const body = me.body as { firm: { id: string }; viewing: { staffName: string } | null };
    expect(body.firm.id).toBe(firm.firmId);
    expect(body.viewing?.staffName).toBe("Platform support");
    await staff.get("/api/portal/members").expect(200);
    await staff
      .post("/api/portal/invites")
      .set("Origin", ORIGIN)
      .send({ name: "Sneaky", email: "sneaky@example.test", role: "lawyer" })
      .expect(403);
    await staff
      .put("/api/portal/notification-prefs")
      .set("Origin", ORIGIN)
      .send({ prefs: [] })
      .expect(403);
    // Outside the portal the staff member is still themselves.
    await staff.get("/api/admin/firms").expect(200);
    const audit = await t.db.auditLog.findFirst({ where: { action: "firm.view_started" } });
    expect(audit?.firmId).toBe(firm.firmId);
  });

  it("ending the view puts the staff member back outside the portal", async () => {
    const staff = await platformUser(t, "admin");
    await staff.post(`/api/admin/impersonate/${firm.firmId}`).set("Origin", ORIGIN).expect(200);
    await staff.get("/api/portal/members").expect(200);
    await staff.delete("/api/admin/impersonate").set("Origin", ORIGIN).expect(204);
    await staff.get("/api/portal/members").expect(403);
  });
});

describe("data requests (A-15)", () => {
  it("only platform admins can look up, export or delete", async () => {
    await support.get("/api/admin/data-requests").expect(403);
    await firm.owner.get("/api/admin/data-requests").expect(403);
    for (const path of ["preview", "export"]) {
      await support
        .post(`/api/admin/data-requests/${path}`)
        .set("Origin", ORIGIN)
        .send({ email: "someone@example.test" })
        .expect(403);
    }
    await support
      .post("/api/admin/data-requests/delete")
      .set("Origin", ORIGIN)
      .send({ email: "someone@example.test", confirm: "someone@example.test" })
      .expect(403);
    await admin.get("/api/admin/data-requests").expect(200);
  });

  it("an unknown email finds nothing, and delete needs the email typed twice", async () => {
    await admin
      .post("/api/admin/data-requests/preview")
      .set("Origin", ORIGIN)
      .send({ email: "nobody-here@example.test" })
      .expect(404);
    await admin
      .post("/api/admin/data-requests/delete")
      .set("Origin", ORIGIN)
      .send({ email: "a@example.test", confirm: "b@example.test" })
      .expect(422);
  });
});

describe("calendar links (P-13)", () => {
  it("only a lawyer links their own calendar", async () => {
    await firm.owner.post("/api/portal/calendar/google/connect").set("Origin", ORIGIN).expect(403);
    await firmAdmin.browser
      .post("/api/portal/calendar/google/connect")
      .set("Origin", ORIGIN)
      .expect(403);
    await admin.post("/api/portal/calendar/google/connect").set("Origin", ORIGIN).expect(403);
  });

  it("the link must come back to the same lawyer who started it", async () => {
    const start = await lawyer.browser
      .post("/api/portal/calendar/google/connect")
      .set("Origin", ORIGIN)
      .expect(200);
    const url = new URL((start.body as { url: string }).url);
    const callback = `/api/portal/calendar/callback${url.search}`;
    const stolen = await otherLawyer.browser.get(callback).expect(303);
    expect(stolen.headers.location).toContain("calendar=error");
    const done = await lawyer.browser.get(callback).expect(303);
    expect(done.headers.location).toContain("calendar=connected");
    const status = await lawyer.browser.get("/api/portal/calendar").expect(200);
    expect((status.body as { connection: { provider: string } | null }).connection?.provider).toBe(
      "google",
    );
  });

  it("another lawyer cannot unlink it, nor anyone outside the firm; a manager can", async () => {
    const lawyerId = await lawyerIdOf(lawyer);
    await otherLawyer.browser
      .delete(`/api/portal/calendar/${lawyerId}`)
      .set("Origin", ORIGIN)
      .expect(403);
    await otherFirm.owner
      .delete(`/api/portal/calendar/${lawyerId}`)
      .set("Origin", ORIGIN)
      .expect(404);
    await strangerLawyer.browser
      .delete(`/api/portal/calendar/${lawyerId}`)
      .set("Origin", ORIGIN)
      .expect(403);
    await lawyer.browser.get("/api/portal/calendar/team").expect(403);
    const team = await firmAdmin.browser.get("/api/portal/calendar/team").expect(200);
    expect(JSON.stringify(team.body)).not.toContain(await lawyerIdOf(strangerLawyer));
    await firmAdmin.browser
      .delete(`/api/portal/calendar/${lawyerId}`)
      .set("Origin", ORIGIN)
      .expect(204);
    expect(await t.db.calendarConnection.count({ where: { lawyerId } })).toBe(0);
  });
});

describe("notification choices (P-30)", () => {
  it("each person's choices are their own", async () => {
    await firm.owner
      .put("/api/portal/notification-prefs")
      .set("Origin", ORIGIN)
      .send({ prefs: [{ key: "booking_new", email: false, push: true }] })
      .expect(200);
    const own = await firm.owner.get("/api/portal/notification-prefs").expect(200);
    const mine = (own.body as { key: string; email: boolean }[]).find(
      (p) => p.key === "booking_new",
    );
    expect(mine?.email).toBe(false);
    const theirs = await firmAdmin.browser.get("/api/portal/notification-prefs").expect(200);
    const other = (theirs.body as { key: string; email: boolean }[]).find(
      (p) => p.key === "booking_new",
    );
    expect(other?.email).toBe(true);
    await admin.get("/api/portal/notification-prefs").expect(403);
  });
});
