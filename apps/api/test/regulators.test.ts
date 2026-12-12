import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addMember,
  type Browser,
  createTestApp,
  emailedToken,
  type Firm,
  type Joined,
  ORIGIN,
  PASSWORD,
  PDF,
  platformUser,
  PNG,
  signUpFirm,
  type TestApp,
  unique,
} from "./app.js";

let t: TestApp;
let sraFirm: Firm;
let iaaFirm: Firm;
let firmAdmin: Joined;
let solicitor: Joined;
let admin: Browser;
let support: Browser;
let immigrationId: string;
let familyId: string;

/** The service rules are checked before the lawyers, so any id will do there. */
const ANY_ID = "0190a000-0000-7000-8000-000000000000";

const fields = (response: { body: unknown }) =>
  ((response.body as { fields?: { field: string }[] }).fields ?? []).map((f) => f.field);

const signUp = (body: object) =>
  t
    .browser()
    .post("/api/firms/signup")
    .set("Origin", ORIGIN)
    .send({
      ownerName: "Olga Owner",
      email: `${unique("owner")}@example.test`,
      phone: "07700 900123",
      password: PASSWORD,
      acceptTerms: true,
      ...body,
    });

/** Invites a lawyer and accepts with the given regulator details; returns the accept response. */
async function inviteLawyer(firm: Firm, details: Record<string, string>) {
  const email = `${unique("lawyer")}@example.test`;
  await firm.owner
    .post("/api/portal/invites")
    .set("Origin", ORIGIN)
    .send({ name: "Lee Lawyer", email, role: "lawyer" })
    .expect(204);
  const token = await emailedToken(t, email, /\/portal\/invite\/([\w-]+)/);
  const accept = t
    .browser()
    .post(`/api/invites/${token}`)
    .set("Origin", ORIGIN)
    .field("password", PASSWORD)
    .field("acceptTerms", "true")
    .field("areaIds", JSON.stringify([immigrationId]))
    .field("languages", JSON.stringify(["English"]))
    .field("certificateExpiry", "2099-01-31")
    .attach("photo", PNG, "photo.png")
    .attach("certificate", PDF, "certificate.pdf");
  for (const [key, value] of Object.entries(details)) accept.field(key, value);
  const response = await accept;
  const member = await t.db.firmMember.findFirst({ where: { user: { email } } });
  const lawyer = member
    ? await t.db.lawyerProfile.findFirst({ where: { memberId: member.id } })
    : null;
  return { response, lawyerId: lawyer?.id, memberId: member?.id };
}

const service = (firm: Firm, body: object) =>
  firm.owner
    .post("/api/portal/services")
    .set("Origin", ORIGIN)
    .send({
      name: "First consultation",
      areaId: immigrationId,
      description: "A first talk about your situation.",
      included: "One call.",
      durationMinutes: 30,
      modes: ["video"],
      priceType: "paid",
      pricePence: 6000,
      ...body,
    });

beforeAll(async () => {
  t = await createTestApp();
  const immigration = await t.db.areaOfLaw.update({
    where: { slug: "immigration" },
    data: { immigration: true },
  });
  immigrationId = immigration.id;
  familyId = (await t.db.areaOfLaw.findFirstOrThrow({ where: { slug: "family" } })).id;
  sraFirm = await signUpFirm(t, "500001");
  firmAdmin = await addMember(t, sraFirm, "firm_admin");
  solicitor = await addMember(t, sraFirm, "lawyer");

  const iaaOwner = t.browser();
  const ownerEmail = `${unique("owner")}@example.test`;
  await iaaOwner
    .post("/api/firms/signup")
    .set("Origin", ORIGIN)
    .send({
      accountType: "firm",
      regulator: "iaa",
      regulatorNumber: "F201900001",
      firmName: "North Advice",
      ownerName: "Ivy Adviser",
      email: ownerEmail,
      phone: "07700 900124",
      password: PASSWORD,
      iaaLevel: 2,
      iaaCategories: ["immigration"],
      acceptTerms: true,
    })
    .expect(201);
  const me = await iaaOwner.get("/api/auth/me").expect(200);
  iaaFirm = { owner: iaaOwner, ownerEmail, firmId: (me.body as { firm: { id: string } }).firm.id };

  for (const firm of [sraFirm, iaaFirm]) {
    await t.db.firmArea.createMany({
      data: [{ firmId: firm.firmId, areaId: immigrationId }],
    });
  }
  await t.db.firmArea.create({ data: { firmId: sraFirm.firmId, areaId: familyId } });
  admin = await platformUser(t, "admin");
  support = await platformUser(t, "support");
});
afterAll(() => t.close());

describe("signing up with a regulator (PRD 5.10)", () => {
  it("an IAA firm needs a level and at least one category", async () => {
    const response = await signUp({
      regulator: "iaa",
      regulatorNumber: "F201900002",
      firmName: "No Level Advice",
    }).expect(422);
    expect(fields(response)).toEqual(expect.arrayContaining(["iaaLevel", "iaaCategories"]));
  });

  it("an IAA adviser cannot join as an individual, and a BSB firm cannot join", async () => {
    const iaa = await signUp({
      accountType: "individual",
      regulator: "iaa",
      regulatorNumber: "F201900003",
      iaaLevel: 1,
      iaaCategories: ["immigration"],
    }).expect(422);
    expect(fields(iaa)).toContain("regulator");
    const bsb = await signUp({
      regulator: "bsb",
      regulatorNumber: "BSB12345",
      firmName: "Chambers",
    }).expect(422);
    expect(fields(bsb)).toContain("regulator");
  });

  it("the IAA firm is stored with its level and categories", async () => {
    const firm = await t.db.firm.findUniqueOrThrow({ where: { id: iaaFirm.firmId } });
    expect(firm).toMatchObject({
      regulator: "iaa",
      regulatorNumber: "F201900001",
      accountType: "firm",
      iaaLevel: 2,
      iaaCategories: ["immigration"],
    });
  });
});

describe("advisers and areas of law", () => {
  it("an IAA firm cannot offer family law", async () => {
    const response = await iaaFirm.owner
      .put("/api/portal/me/lawyer")
      .set("Origin", ORIGIN)
      .field("regulator", "iaa")
      .field("regulatorNumber", "F201900001")
      .field("iaaLevel", "2")
      .field("iaaCategories", JSON.stringify(["immigration"]))
      .field("areaIds", JSON.stringify([familyId]))
      .field("languages", JSON.stringify(["English"]))
      .field("certificateExpiry", "2099-01-31")
      .attach("photo", PNG, "photo.png")
      .attach("certificate", PDF, "certificate.pdf")
      .expect(422);
    expect(fields(response)).toContain("areaIds");
  });

  it("an IAA adviser cannot sit above the firm's level or outside its categories", async () => {
    const tooHigh = await inviteLawyer(iaaFirm, {
      regulator: "iaa",
      regulatorNumber: "F201900001",
      iaaLevel: "3",
      iaaCategories: JSON.stringify(["immigration"]),
    });
    expect(tooHigh.response.status).toBe(422);
    const wrongCategory = await inviteLawyer(iaaFirm, {
      regulator: "iaa",
      regulatorNumber: "F201900001",
      iaaLevel: "1",
      iaaCategories: JSON.stringify(["asylum_protection"]),
    });
    expect(wrongCategory.response.status).toBe(422);
  });
});

describe("services and who can deliver them (P-41)", () => {
  it("an immigration service needs an IAA level and category; other areas cannot have one", async () => {
    const missing = await service(sraFirm, { lawyerIds: [ANY_ID] }).expect(422);
    expect(fields(missing)).toContain("requiredIaaLevel");
    const family = await service(sraFirm, {
      areaId: familyId,
      requiredIaaLevel: 1,
      iaaCategory: "immigration",
      lawyerIds: [ANY_ID],
    }).expect(422);
    expect(fields(family)).toContain("areaId");
  });

  it("an IAA firm cannot offer a service above its own level", async () => {
    const response = await service(iaaFirm, {
      requiredIaaLevel: 3,
      iaaCategory: "immigration",
      lawyerIds: [ANY_ID],
    }).expect(422);
    expect(fields(response)).toContain("requiredIaaLevel");
  });

  it("an adviser below the service's level cannot be put on it", async () => {
    const levelOne = await inviteLawyer(iaaFirm, {
      regulator: "iaa",
      regulatorNumber: "F201900001",
      iaaLevel: "1",
      iaaCategories: JSON.stringify(["immigration"]),
    });
    expect(levelOne.response.status).toBe(200);
    const refused = await service(iaaFirm, {
      requiredIaaLevel: 2,
      iaaCategory: "immigration",
      lawyerIds: [levelOne.lawyerId],
    }).expect(422);
    expect(fields(refused)).toContain("lawyerIds");
    await service(iaaFirm, {
      requiredIaaLevel: 1,
      iaaCategory: "immigration",
      lawyerIds: [levelOne.lawyerId],
    }).expect(201);
  });

  it("a CILEx lawyer delivers immigration work only once our team authorises it", async () => {
    const cilex = await inviteLawyer(sraFirm, {
      regulator: "cilex",
      regulatorNumber: "CX123456",
    });
    expect(cilex.response.status).toBe(200);
    const body = { requiredIaaLevel: 1, iaaCategory: "immigration", lawyerIds: [cilex.lawyerId] };
    await service(sraFirm, body).expect(422);

    await support
      .post(`/api/admin/lawyers/${cilex.lawyerId}/immigration`)
      .set("Origin", ORIGIN)
      .send({ authorised: true })
      .expect(403);
    await admin
      .post(`/api/admin/lawyers/${cilex.lawyerId}/immigration`)
      .set("Origin", ORIGIN)
      .send({ authorised: true })
      .expect(204);
    await service(sraFirm, body).expect(201);
    const log = await t.db.auditLog.findFirst({
      where: { action: "lawyer.immigration_authorised", entityId: cilex.lawyerId },
    });
    expect(log).not.toBeNull();
  });

  it("the immigration tick is only for CILEx lawyers", async () => {
    const solicitorId = (
      await t.db.lawyerProfile.findFirstOrThrow({ where: { memberId: solicitor.memberId } })
    ).id;
    await admin
      .post(`/api/admin/lawyers/${solicitorId}/immigration`)
      .set("Origin", ORIGIN)
      .send({ authorised: true })
      .expect(422);
  });
});

describe("the owner confirms a lawyer works for the firm (PRD W2 step 3)", () => {
  it("an invited lawyer starts unconfirmed, and the owner is emailed", async () => {
    const lawyer = await t.db.lawyerProfile.findFirstOrThrow({
      where: { memberId: solicitor.memberId },
    });
    expect(lawyer.worksForUsAt).toBeNull();
    const mail = await t.db.message.findFirst({
      where: { to: sraFirm.ownerEmail, body: { contains: "Confirm they work for you" } },
    });
    expect(mail).not.toBeNull();
  });

  it("only the owner can confirm, and only for their own firm", async () => {
    const path = `/api/portal/members/${solicitor.memberId}/works-for-us`;
    await firmAdmin.browser.post(path).set("Origin", ORIGIN).expect(403);
    await solicitor.browser.post(path).set("Origin", ORIGIN).expect(403);
    await iaaFirm.owner.post(path).set("Origin", ORIGIN).expect(404);
    await sraFirm.owner.post(path).set("Origin", ORIGIN).expect(204);
    const lawyer = await t.db.lawyerProfile.findFirstOrThrow({
      where: { memberId: solicitor.memberId },
    });
    expect(lawyer.worksForUsAt).not.toBeNull();
    const log = await t.db.auditLog.findFirst({
      where: { action: "lawyer.works_for_us", entityId: lawyer.id },
    });
    expect(log).not.toBeNull();
  });
});
