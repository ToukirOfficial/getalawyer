import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addMember,
  createTestApp,
  type Firm,
  type Joined,
  ORIGIN,
  signUpFirm,
  type TestApp,
} from "./app.js";

let t: TestApp;
let a: Firm;
let b: Firm;
let bLawyer: Joined;

beforeAll(async () => {
  t = await createTestApp();
  a = await signUpFirm(t, "500001");
  b = await signUpFirm(t, "500002");
  await addMember(t, a, "lawyer");
  bLawyer = await addMember(t, b, "lawyer");
});
afterAll(() => t.close());

describe("one firm never sees or changes another firm's data", () => {
  it("the team list holds only the firm's own people and invites", async () => {
    await b.owner
      .post("/api/portal/invites")
      .set("Origin", ORIGIN)
      .send({ name: "B Invitee", email: "b-invitee@example.test", role: "lawyer" })
      .expect(204);
    const team = await a.owner.get("/api/portal/members").expect(200);
    const text = JSON.stringify(team.body);
    expect(text).not.toContain(bLawyer.email);
    expect(text).not.toContain(b.ownerEmail);
    expect(text).not.toContain("b-invitee@example.test");
    expect((team.body as { members: unknown[] }).members).toHaveLength(2);
  });

  it("another firm's member cannot be changed or removed", async () => {
    await a.owner
      .patch(`/api/portal/members/${bLawyer.memberId}`)
      .set("Origin", ORIGIN)
      .send({ role: "firm_admin" })
      .expect(404);
    await a.owner
      .delete(`/api/portal/members/${bLawyer.memberId}`)
      .set("Origin", ORIGIN)
      .expect(404);
    await bLawyer.browser.get("/api/auth/me").expect(200);
  });

  it("another firm's invite cannot be resent or cancelled", async () => {
    const invite = await t.db.invite.findFirstOrThrow({
      where: { firmId: b.firmId, acceptedAt: null, cancelledAt: null },
    });
    await a.owner.post(`/api/portal/invites/${invite.id}/resend`).set("Origin", ORIGIN).expect(404);
    await a.owner.delete(`/api/portal/invites/${invite.id}`).set("Origin", ORIGIN).expect(404);
    expect(
      (await t.db.invite.findUniqueOrThrow({ where: { id: invite.id } })).cancelledAt,
    ).toBeNull();
  });

  it("another firm's files answer 'not found'", async () => {
    const doc = await t.db.document.findFirstOrThrow({ where: { firmId: b.firmId } });
    await a.owner.get(`/api/files/${doc.fileId}`).expect(404);
    await b.owner.get(`/api/files/${doc.fileId}`).expect(200);
  });
});
