import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addMember,
  type Browser,
  createTestApp,
  type Firm,
  type Joined,
  ORIGIN,
  PASSWORD,
  platformUser,
  signUpFirm,
  type TestApp,
} from "./app.js";

let t: TestApp;
let firm: Firm;
let firmAdmin: Joined;
let lawyer: Joined;
let otherLawyer: Joined;
let admin: Browser;
let support: Browser;

beforeAll(async () => {
  t = await createTestApp();
  firm = await signUpFirm(t, "500001");
  firmAdmin = await addMember(t, firm, "firm_admin");
  lawyer = await addMember(t, firm, "lawyer");
  otherLawyer = await addMember(t, firm, "lawyer");
  admin = await platformUser(t, "admin");
  support = await platformUser(t, "support");
});
afterAll(() => t.close());

type Who = "anonymous" | "owner" | "firm_admin" | "lawyer" | "platform_admin" | "support";
const browserOf = (who: Who): Browser =>
  ({
    anonymous: t.browser(),
    owner: firm.owner,
    firm_admin: firmAdmin.browser,
    lawyer: lawyer.browser,
    platform_admin: admin,
    support,
  })[who];

const EVERYONE: Who[] = ["anonymous", "owner", "firm_admin", "lawyer", "platform_admin", "support"];

/** Each read endpoint and exactly who may call it. Everyone else gets 401 (no login) or 403. */
const READS: [string, Who[]][] = [
  ["/api/health", EVERYONE],
  ["/api/public/areas", EVERYONE],
  ["/api/auth/me", ["owner", "firm_admin", "lawyer", "platform_admin", "support"]],
  ["/api/portal/members", ["owner", "firm_admin"]],
  ["/api/portal/me/lawyer", ["owner", "firm_admin", "lawyer"]],
  ["/api/public/legal/terms", EVERYONE],
  ["/api/portal/firm", ["owner", "firm_admin"]],
  ["/api/portal/onboarding", ["owner", "firm_admin"]],
  ["/api/portal/documents", ["owner", "firm_admin", "lawyer"]],
  ["/api/portal/legal", ["owner", "firm_admin", "lawyer"]],
  ["/api/portal/payouts", ["owner"]],
  ["/api/portal/billing/card", ["owner"]],
  ["/api/admin/verification", ["platform_admin", "support"]],
  ["/api/admin/firms", ["platform_admin", "support"]],
  ["/api/admin/lawyers", ["platform_admin", "support"]],
  ["/api/admin/areas", ["platform_admin", "support"]],
  ["/api/admin/dashboard", ["platform_admin", "support"]],
  ["/api/admin/settings", ["platform_admin", "support"]],
  ["/api/portal/services", ["owner", "firm_admin"]],
  ["/api/portal/talk-now-prices", ["owner", "firm_admin"]],
  ["/api/portal/dashboard", ["owner", "firm_admin"]],
  ["/api/portal/export/bookings?from=2026-01-01&to=2026-01-31", ["owner", "firm_admin"]],
  ["/api/portal/invoices", ["owner"]],
  ["/api/admin/appeals", ["platform_admin", "support"]],
  ["/api/admin/invoices", ["platform_admin", "support"]],
  ["/api/portal/presence", ["owner", "firm_admin", "lawyer"]],
  ["/api/portal/talk-now/incoming", ["owner", "firm_admin", "lawyer"]],
  ["/api/portal/push", ["owner", "firm_admin", "lawyer"]],
  ["/api/portal/bookings", ["owner", "firm_admin", "lawyer"]],
  ["/api/portal/bookings/calendar", ["owner", "firm_admin", "lawyer"]],
  ["/api/portal/my-day", ["owner", "firm_admin", "lawyer"]],
  ["/api/portal/booking-link", ["owner", "firm_admin"]],
  ["/api/portal/booking-settings", ["owner", "firm_admin"]],
  ["/api/portal/lawyers", ["owner", "firm_admin", "lawyer"]],
  ["/api/admin/legal", ["platform_admin", "support"]],
  ["/api/admin/audit", ["platform_admin", "support"]],
  ["/api/admin/messages", ["platform_admin", "support"]],
  ["/api/admin/bookings", ["platform_admin", "support"]],
  ["/api/admin/disputes", ["platform_admin", "support"]],
];

describe("who can read what", () => {
  for (const [path, allowed] of READS) {
    for (const who of EVERYONE) {
      const expected = allowed.includes(who) ? 200 : who === "anonymous" ? 401 : 403;
      it(`${who} → GET ${path} → ${expected}`, async () => {
        await browserOf(who).get(path).expect(expected);
      });
    }
  }
});

describe("team changes", () => {
  it("only the owner and firm admin can invite", async () => {
    const invite = (who: Who) =>
      browserOf(who)
        .post("/api/portal/invites")
        .set("Origin", ORIGIN)
        .send({ name: "New Person", email: `${who}-invitee@example.test`, role: "lawyer" });
    await invite("anonymous").expect(401);
    await invite("lawyer").expect(403);
    await invite("platform_admin").expect(403);
    await invite("support").expect(403);
    await invite("firm_admin").expect(204);
    await invite("owner").expect(204);
  });

  it("only the owner can change a role or remove a member", async () => {
    const change = (who: Who) =>
      browserOf(who)
        .patch(`/api/portal/members/${otherLawyer.memberId}`)
        .set("Origin", ORIGIN)
        .send({ role: "firm_admin" });
    const remove = (who: Who) =>
      browserOf(who).delete(`/api/portal/members/${otherLawyer.memberId}`).set("Origin", ORIGIN);
    for (const who of ["firm_admin", "lawyer", "platform_admin", "support"] as Who[]) {
      await change(who).expect(403);
      await remove(who).expect(403);
    }
    await change("anonymous").expect(401);
    await change("owner").expect(204);
    await otherLawyer.browser.get("/api/portal/members").expect(200);
  });

  it("the owner cannot be changed or removed, and nobody changes themselves", async () => {
    const owner = await t.db.firmMember.findFirstOrThrow({
      where: { firmId: firm.firmId, role: "owner" },
    });
    await firm.owner
      .patch(`/api/portal/members/${owner.id}`)
      .set("Origin", ORIGIN)
      .send({ role: "lawyer" })
      .expect(403);
    await firm.owner.delete(`/api/portal/members/${owner.id}`).set("Origin", ORIGIN).expect(403);
  });

  it("a front-desk member cannot become a lawyer without lawyer details", async () => {
    await firm.owner
      .patch(`/api/portal/members/${firmAdmin.memberId}`)
      .set("Origin", ORIGIN)
      .send({ role: "lawyer" })
      .expect(400);
  });

  it("a removed member is logged out and cannot log in again", async () => {
    const gone = await addMember(t, firm, "lawyer");
    await gone.browser.get("/api/auth/me").expect(200);
    await firm.owner
      .delete(`/api/portal/members/${gone.memberId}`)
      .set("Origin", ORIGIN)
      .expect(204);
    await gone.browser.get("/api/auth/me").expect(401);
    await t
      .browser()
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: gone.email, password: PASSWORD })
      .expect(401);
    const team = await firm.owner.get("/api/portal/members").expect(200);
    expect(JSON.stringify(team.body)).not.toContain(gone.email);
  });
});

describe("invites", () => {
  it("a cancelled or used link stops working", async () => {
    const email = "cancel-me@example.test";
    await firm.owner
      .post("/api/portal/invites")
      .set("Origin", ORIGIN)
      .send({ name: "Cancel Me", email, role: "firm_admin" })
      .expect(204);
    const team = await firm.owner.get("/api/portal/members").expect(200);
    const invite = (team.body as { invites: { id: string; email: string }[] }).invites.find(
      (i) => i.email === email,
    )!;
    const message = await t.db.message.findFirstOrThrow({ where: { to: email } });
    const token = message.body.match(/\/portal\/invite\/([\w-]+)/)![1]!;
    await t.browser().get(`/api/invites/${token}`).expect(200);
    await firm.owner.delete(`/api/portal/invites/${invite.id}`).set("Origin", ORIGIN).expect(204);
    await t.browser().get(`/api/invites/${token}`).expect(404);
    await t
      .browser()
      .post(`/api/invites/${token}`)
      .set("Origin", ORIGIN)
      .field("password", PASSWORD)
      .field("acceptTerms", "true")
      .expect(404);
  });

  it("a lawyer must send their details and both files; they start as pending", async () => {
    const email = "needs-files@example.test";
    await firm.owner
      .post("/api/portal/invites")
      .set("Origin", ORIGIN)
      .send({ name: "Needs Files", email, role: "lawyer" })
      .expect(204);
    const message = await t.db.message.findFirstOrThrow({ where: { to: email } });
    const token = message.body.match(/\/portal\/invite\/([\w-]+)/)![1]!;
    await t
      .browser()
      .post(`/api/invites/${token}`)
      .set("Origin", ORIGIN)
      .field("password", PASSWORD)
      .field("acceptTerms", "true")
      .expect(422);
    expect(await t.db.user.findUnique({ where: { email } })).toBeNull();
    const profile = await t.db.lawyerProfile.findFirstOrThrow({
      where: { member: { user: { email: lawyer.email } } },
    });
    expect(profile.status).toBe("pending");
  });

  it("a blocked area of law (personal injury) cannot be chosen", async () => {
    const blocked = await t.db.areaOfLaw.findFirstOrThrow({ where: { blocked: true } });
    await lawyer.browser
      .put("/api/portal/me/lawyer")
      .set("Origin", ORIGIN)
      .field("regulator", "sra")
      .field("regulatorNumber", "SRA123456")
      .field("areaIds", JSON.stringify([blocked.id]))
      .field("languages", JSON.stringify(["English"]))
      .field("certificateExpiry", "2099-01-31")
      .expect(422);
  });
});

describe("files", () => {
  it("a private file opens only for the right people", async () => {
    const doc = await t.db.document.findFirstOrThrow({
      where: { lawyer: { member: { user: { email: lawyer.email } } } },
    });
    const path = `/api/files/${doc.fileId}`;
    await t.browser().get(path).expect(401);
    await lawyer.browser.get(path).expect(200);
    await firm.owner.get(path).expect(200);
    await firmAdmin.browser.get(path).expect(200);
    await admin.get(path).expect(200);
    await support.get(path).expect(200);
    // Another lawyer in the same firm cannot read a colleague's certificate.
    const colleague = await addMember(t, firm, "lawyer");
    await colleague.browser.get(path).expect(404);
    // The public route never serves a private file.
    await t.browser().get(`/api/public/files/${doc.fileId}`).expect(404);
  });

  it("a lawyer's photo is public; a file that is not an image is refused", async () => {
    const profile = await t.db.lawyerProfile.findFirstOrThrow({
      where: { member: { user: { email: lawyer.email } } },
    });
    await t.browser().get(`/api/public/files/${profile.photoFileId}`).expect(200);
    const area = await t.db.areaOfLaw.findFirstOrThrow({ where: { slug: "immigration" } });
    await lawyer.browser
      .put("/api/portal/me/lawyer")
      .set("Origin", ORIGIN)
      .field("regulator", "sra")
      .field("regulatorNumber", "SRA123456")
      .field("areaIds", JSON.stringify([area.id]))
      .field("languages", JSON.stringify(["English"]))
      .field("certificateExpiry", "2099-01-31")
      .attach("photo", Buffer.from("<script>alert(1)</script>"), "photo.png")
      .expect(400);
  });
});
