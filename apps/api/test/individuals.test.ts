import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { OnboardingDto } from "@gal/shared";
import {
  type Browser,
  createTestApp,
  type Firm,
  ORIGIN,
  PASSWORD,
  PDF,
  PNG,
  signUpFirm,
  type TestApp,
  unique,
} from "./app.js";

let t: TestApp;
let firm: Firm;
let solicitor: Browser;
let barrister: Browser;
let employmentId: string;

const fields = (response: { body: unknown }) =>
  ((response.body as { fields?: { field: string }[] }).fields ?? []).map((f) => f.field);

const signUp = (browser: Browser, body: object) =>
  browser
    .post("/api/firms/signup")
    .set("Origin", ORIGIN)
    .send({
      accountType: "individual",
      ownerName: "Sam Freelance",
      email: `${unique("solo")}@example.test`,
      phone: "07700 900125",
      password: PASSWORD,
      acceptTerms: true,
      ...body,
    });

const firmOf = async (browser: Browser) => {
  const me = await browser.get("/api/auth/me").expect(200);
  return (me.body as { firm: { id: string } }).firm.id;
};

beforeAll(async () => {
  t = await createTestApp();
  employmentId = (await t.db.areaOfLaw.create({ data: { name: "Employment", slug: "employment" } }))
    .id;
  firm = await signUpFirm(t, "500001");
  solicitor = t.browser();
  await signUp(solicitor, { regulator: "sra", regulatorNumber: "800001" }).expect(201);
  barrister = t.browser();
  await signUp(barrister, {
    regulator: "bsb",
    regulatorNumber: "BSB48213",
    publicAccess: true,
  }).expect(201);
});
afterAll(() => t.close());

describe("individual sign-up (P-39)", () => {
  it("a solicitor who is not freelance on the SRA register is sent to their firm", async () => {
    const response = await signUp(t.browser(), {
      regulator: "sra",
      regulatorNumber: "700101",
    }).expect(422);
    expect(fields(response)).toContain("regulatorNumber");
    expect(JSON.stringify(response.body)).toContain("ask it to invite you");
  });

  it("a solicitor who is not practising is refused", async () => {
    const response = await signUp(t.browser(), {
      regulator: "sra",
      regulatorNumber: "800009",
    }).expect(422);
    expect(fields(response)).toContain("regulatorNumber");
  });

  it("a freelance solicitor gets one login that is owner and lawyer, named from the register", async () => {
    const firmId = await firmOf(solicitor);
    const account = await t.db.firm.findUniqueOrThrow({
      where: { id: firmId },
      include: { lawyers: true, members: true },
    });
    expect(account).toMatchObject({ accountType: "individual", regulator: "sra" });
    expect(account.members).toHaveLength(1);
    expect(account.members[0]!.role).toBe("owner");
    expect(account.lawyers).toHaveLength(1);
    expect(account.lawyers[0]).toMatchObject({
      memberId: account.members[0]!.id,
      regulator: "sra",
      status: "pending",
      registerName: "Sam Freelance",
    });
    expect(account.lawyers[0]!.worksForUsAt).not.toBeNull();
  });

  it("the same register number cannot open a second account", async () => {
    await signUp(t.browser(), { regulator: "sra", regulatorNumber: "800001" }).expect(409);
  });

  it("a barrister must be Public Access to join on their own", async () => {
    const response = await signUp(t.browser(), {
      regulator: "bsb",
      regulatorNumber: "BSB99001",
    }).expect(422);
    expect(fields(response)).toContain("publicAccess");
    const firmId = await firmOf(barrister);
    const lawyer = await t.db.lawyerProfile.findFirstOrThrow({ where: { firmId } });
    expect(lawyer).toMatchObject({ regulator: "bsb", publicAccess: true });
  });
});

describe("an individual has no team (P-39)", () => {
  it("team and invite endpoints are refused, while a firm's owner can use them", async () => {
    await solicitor.get("/api/portal/members").expect(403);
    await solicitor
      .post("/api/portal/invites")
      .set("Origin", ORIGIN)
      .send({ name: "Pat Person", email: `${unique("x")}@example.test`, role: "lawyer" })
      .expect(403);
    const anyId = "0190a000-0000-7000-8000-000000000000";
    await solicitor.post(`/api/portal/invites/${anyId}/resend`).set("Origin", ORIGIN).expect(403);
    await solicitor.delete(`/api/portal/invites/${anyId}`).set("Origin", ORIGIN).expect(403);
    await solicitor
      .patch(`/api/portal/members/${anyId}`)
      .set("Origin", ORIGIN)
      .send({ role: "lawyer" })
      .expect(403);
    await solicitor.delete(`/api/portal/members/${anyId}`).set("Origin", ORIGIN).expect(403);
    await firm.owner.get("/api/portal/members").expect(200);
  });
});

describe("combined set-up (P-39, P-02)", () => {
  it("the lawyer step is open until photo, areas and certificate are in", async () => {
    const before = (await solicitor.get("/api/portal/onboarding").expect(200))
      .body as OnboardingDto;
    expect(before.steps.lawyer).toBe(false);
    await solicitor
      .put("/api/portal/me/lawyer")
      .set("Origin", ORIGIN)
      .field("regulator", "sra")
      .field("regulatorNumber", "800001")
      .field("areaIds", JSON.stringify([employmentId]))
      .field("languages", JSON.stringify(["English"]))
      .field("certificateExpiry", "2099-01-31")
      .attach("photo", PNG, "photo.png")
      .attach("certificate", PDF, "certificate.pdf")
      .expect(200);
    const after = (await solicitor.get("/api/portal/onboarding").expect(200)).body as OnboardingDto;
    expect(after.steps.lawyer).toBe(true);
    // The account's areas follow the lawyer's.
    const firmId = await firmOf(solicitor);
    const areas = await t.db.firmArea.findMany({ where: { firmId } });
    expect(areas.map((a) => a.areaId)).toEqual([employmentId]);
  });

  it("an individual cannot change the regulator number they signed up with", async () => {
    const response = await solicitor
      .put("/api/portal/me/lawyer")
      .set("Origin", ORIGIN)
      .field("regulator", "sra")
      .field("regulatorNumber", "800002")
      .field("areaIds", JSON.stringify([employmentId]))
      .field("languages", JSON.stringify(["English"]))
      .field("certificateExpiry", "2099-01-31")
      .expect(422);
    expect(fields(response)).toContain("regulatorNumber");
  });

  it("an individual may work remotely with no office; a firm may not", async () => {
    await solicitor
      .put("/api/portal/firm/offices")
      .set("Origin", ORIGIN)
      .send({ offices: [], areaIds: [employmentId], remoteOnly: true })
      .expect(200);
    const after = (await solicitor.get("/api/portal/onboarding").expect(200)).body as OnboardingDto;
    expect(after.steps.offices).toBe(true);
    await firm.owner
      .put("/api/portal/firm/offices")
      .set("Origin", ORIGIN)
      .send({ offices: [], areaIds: [employmentId], remoteOnly: true })
      .expect(422);
  });

  it("a remote-only account cannot sell in-person meetings", async () => {
    const lawyerId = (
      await t.db.lawyerProfile.findFirstOrThrow({ where: { firmId: await firmOf(solicitor) } })
    ).id;
    const body = {
      name: "Settlement agreement review",
      areaId: employmentId,
      description: "I read your settlement agreement and explain it.",
      included: "One call.",
      durationMinutes: 30,
      priceType: "paid",
      pricePence: 6000,
      lawyerIds: [lawyerId],
    };
    const refused = await solicitor
      .post("/api/portal/services")
      .set("Origin", ORIGIN)
      .send({ ...body, modes: ["in_person"] })
      .expect(422);
    expect(fields(refused)).toContain("modes");
    await solicitor
      .post("/api/portal/services")
      .set("Origin", ORIGIN)
      .send({ ...body, modes: ["video"] })
      .expect(201);
  });
});
