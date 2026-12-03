import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { LEGAL_VERSION } from "@gal/shared";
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
  owner: { name: string; email: string };
  admin?: { name: string; email: string };
  lawyers: SeedLawyer[];
}[] = [
  {
    sraNumber: "500001",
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
];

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
  ]);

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
  for (const seed of FIRMS) {
    const register = TEST_REGISTER.find((f) => f.sraNumber === seed.sraNumber)!;
    const firm = await db.firm.create({
      data: {
        name: register.name,
        slug: slugify(register.name),
        sraNumber: register.sraNumber,
        status: "approved",
        phone: register.offices[0]!.phone,
        sraName: register.name,
        sraAuthorised: true,
        sraData: { offices: register.offices },
        sraCheckedAt: new Date(),
      },
    });
    const addMember = async (
      person: { name: string; email: string },
      role: "owner" | "admin" | "lawyer",
    ) => {
      const user = await db.user.create({
        data: { email: person.email, name: person.name, passwordHash, phone: firm.phone },
      });
      await db.consent.create({
        data: {
          documentKey: role === "owner" ? "firm_terms" : "member_terms",
          version: LEGAL_VERSION,
          userId: user.id,
          firmId: firm.id,
          ip: "127.0.0.1",
        },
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
          status: "approved",
          areas: { create: lawyer.areas.map((name) => ({ areaId: areas.get(name)! })) },
        },
      });
      const storageName = `seed-certificate-${profile.id}`;
      const dir = path.join(config.storageDir, firm.id);
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await writeFile(path.join(dir, storageName), PDF, { mode: 0o600 });
      const file = await db.storedFile.create({
        data: {
          firmId: firm.id,
          storageName,
          originalName: "practising-certificate.pdf",
          mime: "application/pdf",
          size: PDF.length,
        },
      });
      await db.document.create({
        data: {
          firmId: firm.id,
          lawyerId: profile.id,
          type: "practising_certificate",
          fileId: file.id,
          expiresOn: nextYear,
          status: "approved",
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
