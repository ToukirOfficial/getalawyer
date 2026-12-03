import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { LEGAL_KEYS, LEGAL_LABELS } from "@gal/shared";
import { PasswordService } from "../auth/password.service.js";
import { slugify } from "../common/slug.js";
import { loadConfig, loadRootEnv } from "../config.js";
import { PrismaClient } from "../generated/prisma/client.js";
import { TEST_REGISTER } from "../sra/sra.service.js";

/**
 * Demo data for development: made-up firms and people only. Safe to run again: it clears the
 * tables first. Every login uses SEED_PASSWORD.
 */
const AREAS = [
  { name: "Immigration", crisis: false, blocked: false },
  { name: "Family", crisis: true, blocked: false },
  { name: "Employment", crisis: false, blocked: false },
  { name: "Housing", crisis: false, blocked: false },
  { name: "Criminal", crisis: true, blocked: false },
  { name: "Personal injury", crisis: false, blocked: true },
];

interface SeedLawyer {
  name: string;
  email: string;
  number: string;
  areas: string[];
  languages: string[];
}

const FIRMS: {
  sraNumber: string;
  /** Default: approved and fully set up. "pending" waits in the verification queue. */
  status?: "pending";
  about: string;
  town: string;
  postcode: string;
  owner: { name: string; email: string };
  admin?: { name: string; email: string };
  lawyers: SeedLawyer[];
}[] = [
  {
    sraNumber: "500001",
    about:
      "A city firm helping people and small businesses with visas, work disputes and tenancy problems. Fixed prices, plain English.",
    town: "London",
    postcode: "EC1A 1BB",
    owner: { name: "Olivia Harbour", email: "owner@harbourfinch.example" },
    admin: { name: "Farah Desk", email: "admin@harbourfinch.example" },
    lawyers: [
      {
        name: "Leo Finch",
        email: "lawyer@harbourfinch.example",
        number: "SRA700101",
        areas: ["Immigration", "Employment"],
        languages: ["English", "Urdu"],
      },
      {
        name: "Amara Okoye",
        email: "amara@harbourfinch.example",
        number: "SRA700102",
        areas: ["Immigration", "Housing"],
        languages: ["English", "French"],
      },
    ],
  },
  {
    sraNumber: "500002",
    about:
      "Employment and housing lawyers in central Manchester. We explain where you stand and what to do next, in one call.",
    town: "Manchester",
    postcode: "M1 1AE",
    owner: { name: "Nadia Northgate", email: "owner@northgate.example" },
    lawyers: [
      {
        name: "Tomasz Kowalski",
        email: "tomasz@northgate.example",
        number: "SRA700201",
        areas: ["Employment", "Housing"],
        languages: ["English", "Polish"],
      },
    ],
  },
  {
    sraNumber: "500003",
    about:
      "A small family law practice in Leeds: divorce, children and money arrangements, handled calmly and clearly.",
    town: "Leeds",
    postcode: "LS1 4DY",
    owner: { name: "Grace Calder", email: "owner@calderfamily.example" },
    lawyers: [
      {
        name: "Priya Shah",
        email: "priya@calderfamily.example",
        number: "SRA700301",
        areas: ["Family"],
        languages: ["English", "Gujarati", "Hindi"],
      },
    ],
  },
  {
    sraNumber: "500006",
    status: "pending",
    about:
      "Immigration advice in Cardiff for families, students and workers. This made-up firm is waiting in the verification queue.",
    town: "Cardiff",
    postcode: "CF10 1EP",
    owner: { name: "Rhys Rivers", email: "owner@riverside.example" },
    lawyers: [
      {
        name: "Carys Lloyd",
        email: "carys@riverside.example",
        number: "SRA700601",
        areas: ["Immigration"],
        languages: ["English", "Welsh"],
      },
    ],
  },
];

const LEGAL_BODY = (title: string) =>
  [
    `${title} — placeholder text for development.`,
    "",
    "1. Get A Lawyer is a marketplace, not a law firm. Legal services are provided by the law firm you book.",
    "2. The firm is the data controller of its client data; Get A Lawyer is the processor.",
    "3. This text is replaced by the reviewed legal wording before go-live.",
  ].join("\n");

/** The smallest valid PDF, standing in for an uploaded certificate. */
const PDF = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
);

async function main(): Promise<void> {
  loadRootEnv();
  const config = loadConfig();
  if (config.isProduction) throw new Error("The demo seed never runs in production.");
  const password = process.env.SEED_PASSWORD?.trim() || "Demo-pass-2026";
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: config.databaseUrl }) });
  const passwordHash = await new PasswordService().hash(password);

  await db.$transaction([
    db.auditLog.deleteMany(),
    db.message.deleteMany(),
    db.consent.deleteMany(),
    db.firm.deleteMany(),
    db.user.deleteMany(),
    db.areaOfLaw.deleteMany(),
    db.legalDocument.deleteMany(),
    db.webhookEvent.deleteMany(),
  ]);
  await db.legalDocument.createMany({
    data: LEGAL_KEYS.map((key) => ({
      key,
      version: 1,
      title: LEGAL_LABELS[key],
      body: LEGAL_BODY(LEGAL_LABELS[key]),
    })),
  });

  await db.user.createMany({
    data: [
      { email: "admin@getalawyer.example", name: "Ada Admin", passwordHash, platformRole: "admin" },
      {
        email: "support@getalawyer.example",
        name: "Sam Support",
        passwordHash,
        platformRole: "support",
      },
    ],
  });
  const areas = new Map<string, string>();
  for (const [index, area] of AREAS.entries()) {
    const row = await db.areaOfLaw.create({
      data: { ...area, slug: slugify(area.name), sortOrder: index },
    });
    areas.set(area.name, row.id);
  }

  const nextYear = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 9, 31));
  const storeFile = async (firmId: string, storageName: string, originalName: string) => {
    const dir = path.join(config.storageDir, firmId);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(path.join(dir, storageName), PDF, { mode: 0o600 });
    return db.storedFile.create({
      data: { firmId, storageName, originalName, mime: "application/pdf", size: PDF.length },
    });
  };
  for (const seed of FIRMS) {
    const approved = seed.status !== "pending";
    const register = TEST_REGISTER.find((f) => f.sraNumber === seed.sraNumber)!;
    const firm = await db.firm.create({
      data: {
        name: register.name,
        slug: slugify(register.name),
        sraNumber: register.sraNumber,
        status: approved ? "approved" : "pending",
        phone: register.offices[0]!.phone,
        sraName: register.name,
        sraAuthorised: true,
        sraData: { offices: register.offices },
        sraCheckedAt: new Date(),
        about: seed.about,
        languages: [...new Set(seed.lawyers.flatMap((lawyer) => lawyer.languages))],
        submittedAt: new Date(),
        approvedAt: approved ? new Date() : null,
        registerConfirmedAt: approved ? new Date() : null,
        // Stand-in Stripe ids: nothing here exists at Stripe.
        stripeAccountId: `acct_standin_seed${seed.sraNumber}`,
        payoutsReady: true,
        stripeCustomerId: `cus_standin_seed${seed.sraNumber}`,
        stripePaymentMethodId: "pm_standin",
        cardBrand: "visa",
        cardLast4: "4242",
        offices: {
          create: { line1: "1 Example Street", town: seed.town, postcode: seed.postcode },
        },
        areas: {
          create: [...new Set(seed.lawyers.flatMap((lawyer) => lawyer.areas))].map((name) => ({
            areaId: areas.get(name)!,
          })),
        },
      },
    });
    const insurance = await storeFile(firm.id, `seed-insurance-${firm.id}`, "insurance.pdf");
    await db.document.create({
      data: {
        firmId: firm.id,
        type: "insurance",
        fileId: insurance.id,
        expiresOn: nextYear,
        status: approved ? "approved" : "pending",
      },
    });
    const addMember = async (
      person: { name: string; email: string },
      role: "owner" | "admin" | "lawyer",
    ) => {
      const user = await db.user.create({
        data: { email: person.email, name: person.name, passwordHash, phone: firm.phone },
      });
      await db.consent.createMany({
        data: (role === "owner" ? ["firm_terms", "dpa", "privacy"] : ["member_terms"]).map(
          (documentKey) => ({
            documentKey,
            version: "1",
            userId: user.id,
            firmId: firm.id,
            ip: "127.0.0.1",
          }),
        ),
      });
      return db.firmMember.create({ data: { firmId: firm.id, userId: user.id, role } });
    };
    await addMember(seed.owner, "owner");
    if (seed.admin) await addMember(seed.admin, "admin");
    for (const lawyer of seed.lawyers) {
      const member = await addMember(lawyer, "lawyer");
      const profile = await db.lawyerProfile.create({
        data: {
          firmId: firm.id,
          memberId: member.id,
          regulator: "sra",
          regulatorNumber: lawyer.number,
          languages: lawyer.languages,
          status: approved ? "approved" : "pending",
          areas: { create: lawyer.areas.map((name) => ({ areaId: areas.get(name)! })) },
        },
      });
      const file = await storeFile(
        firm.id,
        `seed-certificate-${profile.id}`,
        "practising-certificate.pdf",
      );
      await db.document.create({
        data: {
          firmId: firm.id,
          lawyerId: profile.id,
          type: "practising_certificate",
          fileId: file.id,
          expiresOn: nextYear,
          status: approved ? "approved" : "pending",
        },
      });
    }
  }
  await db.$disconnect();
  console.log(`Seeded ${FIRMS.length} firms. Every demo login uses the password in SEED_PASSWORD.`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
