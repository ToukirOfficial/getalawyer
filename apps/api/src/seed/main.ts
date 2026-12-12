import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  checksNeeded,
  LAWYER_CHECKS,
  LEGAL_KEYS,
  LEGAL_LABELS,
  RECHECK_REGULATORS,
  registerTicks,
} from "@gal/shared";
import { hashToken, linkToken } from "../bookings/booking-link.js";
import { PasswordService } from "../auth/password.service.js";
import { slugify } from "../common/slug.js";
import { InvoicesService } from "../billing/invoices.service.js";
import { AuditService } from "../common/audit.service.js";
import { type AppConfig, loadConfig, loadRootEnv } from "../config.js";
import { FilesService } from "../files/files.service.js";
import type { NotificationsService } from "../notifications/notifications.service.js";
import type { PrismaService } from "../prisma/prisma.module.js";
import type { QueueService } from "../queue/queue.service.js";
import { StripeService } from "../stripe/stripe.service.js";
import { PresenceService } from "../directory/presence.service.js";
import { PrismaClient } from "../generated/prisma/client.js";
import { decideFee } from "../rules/fees.js";
import { addDays, fromLondon, toLondon } from "../rules/london-time.js";
import { TEST_REGISTER, TEST_SOLICITORS } from "../sra/sra.service.js";

/**
 * Demo data for development: made-up firms and people only. Safe to run again: it clears the
 * tables first. Every login uses SEED_PASSWORD.
 */
const AREAS = [
  {
    name: "Immigration",
    crisis: false,
    blocked: false,
    intro:
      "Visas, settlement, citizenship and appeals. Talk to a regulated immigration lawyer about where you stand and what to do next.",
  },
  {
    name: "Family",
    crisis: true,
    blocked: false,
    intro:
      "Divorce, children and money arrangements. Get clear advice from a regulated family lawyer, at a price you see first.",
  },
  {
    name: "Employment",
    crisis: false,
    blocked: false,
    intro:
      "Dismissal, redundancy, pay and settlement agreements. Speak to a regulated employment lawyer before you decide anything.",
  },
  {
    name: "Housing",
    crisis: false,
    blocked: false,
    intro:
      "Eviction notices, deposits, repairs and tenancy disputes. A regulated housing lawyer can tell you your options.",
  },
  {
    name: "Criminal",
    crisis: true,
    blocked: false,
    intro: "Police interviews, charges and court dates. Advice from a regulated criminal lawyer.",
  },
  { name: "Personal injury", crisis: false, blocked: true, intro: null },
];

/** Monday to Friday, 09:00–17:00 UK time, with lunch from 13:00 to 14:00. */
const WEEK = [0, 1, 2, 3, 4].flatMap((weekday) => [
  { weekday, startMinute: 9 * 60, endMinute: 13 * 60 },
  { weekday, startMinute: 14 * 60, endMinute: 17 * 60 },
]);

/** The services every approved demo firm sells, once per area of law it covers. */
const lawyerOf = (area: string) =>
  `${/^[aeiou]/i.test(area) ? "an" : "a"} ${area.toLowerCase()} lawyer`;
const servicesFor = (area: string) => [
  {
    name: `${area} first consultation`,
    description: `Thirty minutes with ${lawyerOf(area)} to go through your situation and your options.`,
    durationMinutes: 30,
    modes: ["video", "phone"] as const,
    priceType: "paid" as const,
    pricePence: 6000,
    depositPence: null,
    included: "A 30-minute call, advice on your options and a short written summary by email.",
    notIncluded: "Drafting documents, writing letters or representing you.",
    keyStages: "1. You book and pay. 2. You talk to the lawyer. 3. You get a written summary.",
    timescale: "Summary sent within two working days.",
    vatNote: "Price includes VAT.",
  },
  {
    name: `${area} full review`,
    description: `One hour with ${lawyerOf(area)} who reads your papers before the meeting.`,
    durationMinutes: 60,
    modes: ["video", "phone", "in_person"] as const,
    priceType: "deposit" as const,
    pricePence: 18000,
    depositPence: 5000,
    included: "Review of up to 20 pages, a one-hour meeting and a written action plan.",
    notIncluded: "Court or tribunal fees and any work after the meeting.",
    keyStages: "1. You book and pay the deposit. 2. You send your papers. 3. You meet the lawyer.",
    timescale: "Action plan sent within three working days.",
    vatNote: "Price includes VAT.",
  },
];

interface SeedLawyer {
  name: string;
  email: string;
  number: string;
  areas: string[];
  languages: string[];
  /** Default SRA. */
  regulator?: "sra" | "bsb" | "cilex" | "iaa";
  iaaLevel?: number;
  publicAccess?: boolean;
  /** CILEx only: our team's immigration tick (PRD 5.10). */
  immigrationAuthorised?: boolean;
}

const FIRMS: {
  /** The firm's regulator number. SRA firms take their name and offices from TEST_REGISTER. */
  sraNumber: string;
  /** Default: an SRA firm. */
  regulator?: "sra" | "cilex" | "iaa";
  /** Individual accounts: the owner is the one lawyer (PRD 5.10). */
  individual?: boolean;
  /** Non-SRA firms are not on the SRA register, so their name and phone are given here. */
  name?: string;
  phone?: string;
  iaaLevel?: number;
  /** Default: approved and fully set up. "pending" waits in the verification queue. */
  status?: "pending";
  about: string;
  town: string;
  postcode: string;
  lat: number;
  lng: number;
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
    lat: 51.5246,
    lng: -0.0983,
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
      {
        // CILEx lawyer without immigration authorisation yet: left off immigration services.
        name: "Dylan Hughes",
        email: "dylan@harbourfinch.example",
        number: "CX204411",
        regulator: "cilex",
        immigrationAuthorised: false,
        areas: ["Immigration", "Employment"],
        languages: ["English", "Welsh"],
      },
    ],
  },
  {
    sraNumber: "500002",
    about:
      "Employment and housing lawyers in central Manchester. We explain where you stand and what to do next, in one call.",
    town: "Manchester",
    postcode: "M1 1AE",
    lat: 53.4807,
    lng: -2.2364,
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
    lat: 53.7965,
    lng: -1.5478,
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
    lat: 51.4816,
    lng: -3.1791,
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
  {
    // An IAA-registered firm (made-up number): immigration only, level 2.
    sraNumber: "F201900001",
    regulator: "iaa",
    name: "Moorside Immigration Advice",
    phone: "0113 496 0123",
    iaaLevel: 2,
    about:
      "IAA-registered immigration advisers in Bradford. Visa applications, extensions and family routes, explained step by step.",
    town: "Bradford",
    postcode: "BD1 1HY",
    lat: 53.7938,
    lng: -1.7524,
    owner: { name: "Hamid Moor", email: "owner@moorside.example" },
    lawyers: [
      {
        name: "Sana Iqbal",
        email: "sana@moorside.example",
        number: "F201900001",
        regulator: "iaa",
        iaaLevel: 2,
        areas: ["Immigration"],
        languages: ["English", "Urdu", "Punjabi"],
      },
    ],
  },
  {
    // A freelance solicitor on their own (SRA ID 800001 is freelance in the test register).
    sraNumber: "800001",
    individual: true,
    name: "Sam Freelance",
    phone: "0114 496 0021",
    about:
      "A freelance solicitor in Sheffield for employment problems: settlement agreements, dismissals and workplace disputes.",
    town: "Sheffield",
    postcode: "S1 2HE",
    lat: 53.3811,
    lng: -1.4701,
    owner: { name: "Sam Freelance", email: "sam@freelance.example" },
    lawyers: [
      {
        name: "Sam Freelance",
        email: "sam@freelance.example",
        number: "800001",
        areas: ["Employment"],
        languages: ["English"],
      },
    ],
  },
  {
    // A Public Access barrister (made-up BSB number).
    sraNumber: "BSB48213",
    individual: true,
    name: "Eleanor Marsh",
    phone: "0161 496 0077",
    about:
      "A Public Access barrister in Manchester. Advice on housing and employment cases that may go to a tribunal or court.",
    town: "Manchester",
    postcode: "M2 3WQ",
    lat: 53.4794,
    lng: -2.2453,
    owner: { name: "Eleanor Marsh", email: "eleanor@marsh-chambers.example" },
    lawyers: [
      {
        name: "Eleanor Marsh",
        email: "eleanor@marsh-chambers.example",
        number: "BSB48213",
        regulator: "bsb",
        publicAccess: true,
        areas: ["Housing", "Employment"],
        languages: ["English"],
      },
    ],
  },
];

/** A-25: what a verifier promises before their first check. Placeholder until reviewed. */
const DECLARATION_BODY = [
  "Verifier declaration — placeholder text for development.",
  "",
  "1. I will check each firm and lawyer against the official register, honestly and in full.",
  "2. I will not check, approve or act on my linked firm, and I will tell an admin if any other conflict arises.",
  "3. I will use what I see only for verification and keep it confidential.",
  "4. I know every firm and lawyer page I open is recorded.",
].join("\n");
const FIRM_TERMS_VERIFIER_LINE =
  "4. Some checks are done by independent verifiers who may also be practising lawyers. A verifier never checks their own firm, and every page they open is recorded.";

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

const unique = (id: string, index: number, all: string[]) => all.indexOf(id) === index;
const asLawyer = (lawyerId: string) => ({ lawyerId });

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
    db.booking.deleteMany(),
    db.checkout.deleteMany(),
    db.firm.deleteMany(),
    db.user.deleteMany(),
    db.areaOfLaw.deleteMany(),
    db.legalDocument.deleteMany(),
    db.webhookEvent.deleteMany(),
    db.setting.deleteMany(),
  ]);
  await db.legalDocument.createMany({
    data: LEGAL_KEYS.map((key) => ({
      key,
      version: 1,
      title: LEGAL_LABELS[key],
      body:
        key === "verifier_declaration"
          ? DECLARATION_BODY
          : key === "firm_terms"
            ? `${LEGAL_BODY(LEGAL_LABELS[key])}\n${FIRM_TERMS_VERIFIER_LINE}`
            : LEGAL_BODY(LEGAL_LABELS[key]),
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
  const adminId = (
    await db.user.findUniqueOrThrow({ where: { email: "admin@getalawyer.example" } })
  ).id;
  const areas = new Map<string, string>();
  for (const [index, area] of AREAS.entries()) {
    const row = await db.areaOfLaw.create({
      data: {
        ...area,
        slug: slugify(area.name),
        sortOrder: index,
        immigration: area.name === "Immigration",
      },
    });
    areas.set(area.name, row.id);
  }

  // Immigration services need a required IAA level and category (PRD 5.10).
  const iaaFor = (area: string) =>
    area === "Immigration"
      ? { requiredIaaLevel: 1, iaaCategory: "immigration" as const }
      : { requiredIaaLevel: null, iaaCategory: null };
  const nextYear = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 9, 31));
  const storeFile = async (firmId: string, storageName: string, originalName: string) => {
    const dir = path.join(config.storageDir, firmId);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(path.join(dir, storageName), PDF, { mode: 0o600 });
    return db.storedFile.create({
      data: { firmId, storageName, originalName, mime: "application/pdf", size: PDF.length },
    });
  };
  /** Demo portraits (prisma/seed-photos, Unsplash stock): stored like an uploaded lawyer photo. */
  const photoDir = fileURLToPath(new URL("../../prisma/seed-photos/", import.meta.url));
  const storePhoto = async (firmId: string, lawyerName: string) => {
    const name = `${slugify(lawyerName)}.jpg`;
    const source = path.join(photoDir, name);
    if (!existsSync(source)) return null;
    const bytes = await readFile(source);
    const dir = path.join(config.storageDir, firmId);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const storageName = `seed-photo-${firmId}-${name}`;
    await writeFile(path.join(dir, storageName), bytes, { mode: 0o600 });
    return db.storedFile.create({
      data: {
        firmId,
        storageName,
        originalName: name,
        mime: "image/jpeg",
        size: bytes.length,
        isPublic: true,
      },
    });
  };
  for (const seed of FIRMS) {
    const approved = seed.status !== "pending";
    const regulator = seed.regulator ?? (seed.individual ? seed.lawyers[0]!.regulator : undefined);
    const sraFirm = (regulator ?? "sra") === "sra" && !seed.individual;
    const register = sraFirm ? TEST_REGISTER.find((f) => f.sraNumber === seed.sraNumber)! : null;
    const solicitor = seed.individual
      ? TEST_SOLICITORS.find((f) => f.sraNumber === seed.sraNumber)
      : undefined;
    const name = register?.name ?? seed.name!;
    const firm = await db.firm.create({
      data: {
        name,
        slug: slugify(name),
        regulator: regulator ?? "sra",
        regulatorNumber: seed.sraNumber,
        accountType: seed.individual ? "individual" : "firm",
        iaaLevel: seed.iaaLevel ?? null,
        iaaCategories: seed.iaaLevel ? ["immigration"] : [],
        status: approved ? "approved" : "pending",
        phone: register?.offices[0]!.phone ?? seed.phone!,
        sraName: register?.name ?? null,
        sraAuthorised: register ? true : null,
        sraData: register ? { offices: register.offices } : undefined,
        sraCheckedAt: register ? new Date() : null,
        about: seed.about,
        languages: [...new Set(seed.lawyers.flatMap((lawyer) => lawyer.languages))],
        submittedAt: new Date(),
        approvedAt: approved ? new Date() : null,
        // Identity check stand-in: the owner's name as the payout account's verified name.
        payoutName: seed.owner.name,
        recheckDueOn:
          approved && (RECHECK_REGULATORS as readonly string[]).includes(regulator ?? "sra")
            ? new Date(`${addDays(toLondon(new Date()).date, 60)}T00:00:00Z`)
            : null,
        // Stand-in Stripe ids: nothing here exists at Stripe.
        stripeAccountId: `acct_standin_seed${seed.sraNumber.toLowerCase()}`,
        payoutsReady: true,
        stripeCustomerId: `cus_standin_seed${seed.sraNumber.toLowerCase()}`,
        stripePaymentMethodId: "pm_standin",
        cardBrand: "visa",
        cardLast4: "4242",
        offices: {
          create: {
            line1: "1 Example Street",
            town: seed.town,
            postcode: seed.postcode,
            lat: seed.lat,
            lng: seed.lng,
          },
        },
        areas: {
          create: [...new Set(seed.lawyers.flatMap((lawyer) => lawyer.areas))].map((name) => ({
            areaId: areas.get(name)!,
          })),
        },
      },
    });
    // An approved account had every check ticked by the platform admin (PRD 5.10).
    if (approved) {
      await db.verificationCheck.createMany({
        data: checksNeeded(firm.accountType).map((kind) => ({
          firmId: firm.id,
          kind,
          items:
            kind === "register"
              ? registerTicks(
                  firm.regulator,
                  firm.accountType === "individual" ? "person" : "organisation",
                  firm.accountType === "individual",
                ).map((tick) => tick.key)
              : [],
          checkedById: adminId,
        })),
      });
    }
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
    const owner = await addMember(seed.owner, "owner");
    if (seed.admin) await addMember(seed.admin, "admin");
    const lawyerIdsByArea = new Map<string, string[]>();
    for (const lawyer of seed.lawyers) {
      // An individual account's owner is its one lawyer.
      const member = seed.individual ? owner : await addMember(lawyer, "lawyer");
      const lawyerRegulator = lawyer.regulator ?? "sra";
      const photo = await storePhoto(firm.id, lawyer.name);
      const profile = await db.lawyerProfile.create({
        data: {
          firmId: firm.id,
          memberId: member.id,
          photoFileId: photo?.id ?? null,
          regulator: lawyerRegulator,
          regulatorNumber: lawyer.number,
          iaaLevel: lawyer.iaaLevel ?? null,
          iaaCategories: lawyer.iaaLevel ? ["immigration"] : [],
          publicAccess: lawyer.publicAccess ?? false,
          immigrationAuthorised: lawyer.immigrationAuthorised ?? false,
          registerName: solicitor?.name ?? null,
          registerData: solicitor ? { ...solicitor } : undefined,
          registerCheckedAt: solicitor ? new Date() : null,
          worksForUsAt: new Date(),
          languages: lawyer.languages,
          status: approved ? "approved" : "pending",
          areas: { create: lawyer.areas.map((name) => ({ areaId: areas.get(name)! })) },
        },
      });
      if (approved && !seed.individual) {
        await db.verificationCheck.createMany({
          data: LAWYER_CHECKS.map((kind) => ({
            firmId: firm.id,
            lawyerId: profile.id,
            kind,
            items:
              kind === "register"
                ? registerTicks(lawyerRegulator, "person", false).map((tick) => tick.key)
                : [],
            checkedById: adminId,
          })),
        });
        if ((RECHECK_REGULATORS as readonly string[]).includes(lawyerRegulator)) {
          await db.lawyerProfile.update({
            where: { id: profile.id },
            data: { recheckDueOn: new Date(`${addDays(toLondon(new Date()).date, 45)}T00:00:00Z`) },
          });
        }
      }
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
      for (const area of lawyer.areas) {
        // PRD 5.10: a CILEx lawyer without immigration authorisation cannot deliver it.
        if (
          area === "Immigration" &&
          lawyerRegulator === "cilex" &&
          !lawyer.immigrationAuthorised
        ) {
          continue;
        }
        lawyerIdsByArea.set(area, [...(lawyerIdsByArea.get(area) ?? []), profile.id]);
      }
      await db.workingHours.createMany({
        data: WEEK.map((block) => ({ ...block, firmId: firm.id, lawyerId: profile.id })),
      });
    }
    // A firm still waiting for review has not set up what it sells.
    if (!approved) continue;
    let sortOrder = 0;
    await db.service.create({
      data: {
        firmId: firm.id,
        areaId: areas.get(seed.lawyers[0]!.areas[0]!)!,
        ...iaaFor(seed.lawyers[0]!.areas[0]!),
        name: "Free introduction call",
        description: "Fifteen minutes to tell us what has happened and hear how we can help.",
        durationMinutes: 15,
        modes: ["phone"],
        priceType: "free",
        pricePence: 0,
        included: "A 15-minute phone call. No legal advice is given on this call.",
        sortOrder: sortOrder++,
        lawyers: { create: [...lawyerIdsByArea.values()].flat().filter(unique).map(asLawyer) },
      },
    });
    for (const [area, lawyerIds] of lawyerIdsByArea) {
      for (const service of servicesFor(area)) {
        await db.service.create({
          data: {
            ...service,
            modes: [...service.modes],
            firmId: firm.id,
            areaId: areas.get(area)!,
            ...iaaFor(area),
            sortOrder: sortOrder++,
            lawyers: { create: lawyerIds.map(asLawyer) },
          },
        });
      }
    }
    await db.talkNowPrice.createMany({
      data: [
        { firmId: firm.id, minutes: 15, pricePence: 3500, enabled: true },
        { firmId: firm.id, minutes: 30, pricePence: 6000, enabled: true },
        { firmId: firm.id, minutes: 60, pricePence: 11000, enabled: seed.sraNumber === "500001" },
      ],
    });
  }
  // A-23/A-25: a verifier who has accepted the declaration, linked to Moorside (a conflict).
  const moorside = await db.firm.findFirstOrThrow({
    where: { members: { some: { user: { email: "owner@moorside.example" } } } },
    select: { id: true },
  });
  const verifier = await db.user.create({
    data: {
      email: "verifier@getalawyer.example",
      name: "Vera Verifier",
      passwordHash,
      platformRole: "verifier",
      linkedFirmId: moorside.id,
    },
  });
  await db.consent.create({
    data: {
      documentKey: "verifier_declaration",
      version: "1",
      userId: verifier.id,
      ip: "127.0.0.1",
    },
  });
  // Video checks are booked from the verifier's weekly hours (A-24).
  await db.verifierHours.createMany({
    data: WEEK.map((block) => ({ ...block, userId: verifier.id })),
  });
  // Re-checks (W11): Moorside 20 days overdue (red, and hidden from Vera: it is her linked firm),
  // and the barrister due today.
  const today = toLondon(new Date()).date;
  const barrister = await db.firm.findFirstOrThrow({
    where: { regulator: "bsb", accountType: "individual" },
    select: { id: true },
  });
  for (const [firmId, days] of [
    [moorside.id, -20],
    [barrister.id, 0],
  ] as const) {
    const dueOn = new Date(`${addDays(today, days)}T00:00:00Z`);
    await db.firm.update({ where: { id: firmId }, data: { recheckDueOn: dueOn } });
    await db.recheck.create({ data: { firmId, dueOn } });
  }
  const links = await seedBookings(db, config.jwtSecret);
  await seedBilling(db, config);
  // The lawyers are new rows: whoever was online in the old data is forgotten.
  const presence = new PresenceService(config);
  await presence.clear();
  await presence.onModuleDestroy();
  await db.$disconnect();
  console.log(`Seeded ${FIRMS.length} firms. Every demo login uses the password in SEED_PASSWORD.`);
  console.log(`Demo client booking link: ${config.publicUrl}/booking/${links.booking}`);
  console.log(
    `Demo video call (starts 8 minutes after seeding, room open now): ${config.publicUrl}/booking/${links.videoCall}`,
  );
}

const CLIENTS = [
  { name: "Dana Client", email: "dana.client@example.test", phone: "+447700900001" },
  { name: "Imran Aziz", email: "imran.aziz@example.test", phone: "+447700900002" },
  { name: "Grace Okafor", email: "grace.okafor@example.test", phone: "+447700900003" },
  { name: "Tomasz Nowak", email: "tomasz.nowak@example.test", phone: "+447700900004" },
];

/**
 * A few bookings per approved firm, so the bookings list, calendar and My day have something
 * to show: two today, one tomorrow, one finished last week and one cancelled. Returns the
 * secret of the demo client's booking link.
 */
async function seedBookings(
  db: PrismaClient,
  key: Uint8Array,
): Promise<{ booking: string; videoCall: string }> {
  const now = new Date();
  const today = toLondon(now).date;
  const at = (days: number, minute: number) =>
    new Date(fromLondon(addDays(today, days)).getTime() + minute * 60_000);
  // A video call whose room is already open (it opens 10 minutes before), to try the call room.
  const soon = new Date(Math.ceil(now.getTime() / 60_000) * 60_000 + 8 * 60_000);
  const firms = await db.firm.findMany({
    where: { status: "approved" },
    orderBy: { regulatorNumber: "asc" },
    include: {
      offices: { take: 1, orderBy: { createdAt: "asc" } },
      services: {
        where: { priceType: { not: "free" } },
        orderBy: { sortOrder: "asc" },
        include: { lawyers: { take: 1 } },
      },
    },
  });
  const second = await db.lawyerProfile.findFirst({
    where: { member: { user: { email: "amara@harbourfinch.example" } } },
    select: { id: true, firmId: true },
  });
  let counter = 0;
  let demoReference = "";
  for (const firm of firms) {
    const consultation = firm.services.find((service) => service.priceType === "paid")!;
    const review = firm.services.find((service) => service.priceType === "deposit")!;
    const plan = [
      { service: consultation, start: soon, mode: "video", status: "confirmed", client: 1 },
      {
        service: consultation,
        start: new Date(soon.getTime() + 120 * 60_000),
        mode: "phone",
        status: "confirmed",
        client: 2,
      },
      { service: review, start: at(4, 600), mode: "in_person", status: "confirmed", client: 0 },
      { service: consultation, start: at(-6, 660), mode: "video", status: "completed", client: 3 },
      { service: consultation, start: at(3, 840), mode: "phone", status: "cancelled", client: 3 },
      // Yesterday, and nobody has said what happened yet.
      { service: consultation, start: at(-1, 600), mode: "phone", status: "confirmed", client: 1 },
    ] as const;
    const seen = new Set<number>();
    for (const item of plan) {
      const { service } = item;
      const client = CLIENTS[item.client]!;
      const source = item.client === 2 ? "firm_link" : "marketplace";
      const chargedPence =
        service.priceType === "deposit" ? (service.depositPence ?? 0) : service.pricePence;
      const isNewClient = !seen.has(item.client);
      seen.add(item.client);
      const fee = decideFee({
        source,
        isNewClient,
        priceType: service.priceType,
        pricePence: service.pricePence,
        chargedPence,
        feePercent: 20,
        feeMinimumPence: 2500,
        processingFeePence: 100,
      });
      counter++;
      const reference = `GAL-DEMO${String(counter).padStart(4, "0")}`;
      if (item.client === 0 && !demoReference) demoReference = reference;
      const [office] = firm.offices;
      const cancelled = item.status === "cancelled";
      const completed = item.status === "completed";
      // The open video call belongs to the first firm's second lawyer, so the demo lawyer
      // stays free to go online and take talk-now calls.
      const lawyerId =
        item.start === soon && second?.firmId === firm.id
          ? second.id
          : service.lawyers[0]!.lawyerId;
      const booked = await db.booking.create({
        data: {
          reference,
          firmId: firm.id,
          lawyerId,
          serviceId: service.id,
          type: "scheduled",
          mode: item.mode,
          status: item.status,
          source,
          startsAt: item.start,
          endsAt: new Date(item.start.getTime() + service.durationMinutes * 60_000),
          serviceName: service.name,
          officeAddress:
            item.mode === "in_person" && office
              ? [office.line1, office.line2, office.town, office.postcode]
                  .filter(Boolean)
                  .join(", ")
              : null,
          clientName: client.name,
          clientEmail: client.email,
          clientPhone: client.phone,
          summary: item.client === 0 ? "I would like someone to look at my papers." : null,
          tokenHash: hashToken(linkToken(key, reference)),
          isNewClient,
          priceType: service.priceType,
          pricePence: service.pricePence,
          chargedPence,
          feeType: fee.feeType,
          feePence: fee.feePence,
          applicationFeePence: fee.applicationFeePence,
          invoiceFeePence: fee.invoicePence,
          feeStatus:
            fee.feeType === "none" || item.status === "cancelled"
              ? "void"
              : item.status === "completed"
                ? "earned"
                : "pending",
          cutoffHours: firm.cutoffHours,
          ...(cancelled ? { cancelledBy: "client" } : {}),
          events: { create: { firmId: firm.id, type: "booked", note: "Demo booking" } },
          payment: {
            create: {
              firmId: firm.id,
              stripePaymentIntentId: `pi_standin_seed_${counter}`,
              amountPence: chargedPence,
              applicationFeePence: fee.applicationFeePence,
              ...(cancelled
                ? {
                    refundedPence: chargedPence,
                    feeReversedPence: fee.applicationFeePence,
                    status: "refunded" as const,
                  }
                : {}),
            },
          },
          ...(cancelled
            ? {
                refunds: {
                  create: {
                    firmId: firm.id,
                    amountPence: chargedPence,
                    feeReversedPence: fee.applicationFeePence,
                    reason: "The client cancelled in time",
                  },
                },
              }
            : {}),
          ...(completed
            ? {
                review: {
                  create: {
                    firmId: firm.id,
                    lawyerId,
                    rating: counter % 2 === 0 ? 5 : 4,
                    comment: "Clear advice in plain words. I knew what to do next.",
                  },
                },
              }
            : {}),
        },
      });
      // One open problem for the platform team to work on.
      if (completed && firm.id === firms[0]!.id) {
        await db.dispute.create({
          data: {
            bookingId: booked.id,
            firmId: firm.id,
            openedBy: "client",
            message:
              "The lawyer joined fifteen minutes late and we ran out of time before my questions were answered.",
          },
        });
        await db.bookingEvent.create({
          data: {
            bookingId: booked.id,
            firmId: firm.id,
            type: "reported",
            note: "The client reported a problem",
          },
        });
      }
    }
  }
  // The first booking seeded is the first firm's video call.
  return { booking: linkToken(key, demoReference), videoCall: linkToken(key, "GAL-DEMO0001") };
}

/**
 * Fees and invoices to look at: last month each of the first two firms had two free first
 * calls from new clients (a £25 fee each, invoiced). The first firm's invoice is paid by its
 * card. The second firm has no card, so its charge has failed once. One fee appeal waits.
 */
async function seedBilling(db: PrismaClient, config: AppConfig): Promise<void> {
  const firms = await db.firm.findMany({
    where: { status: "approved" },
    orderBy: { regulatorNumber: "asc" },
    take: 2,
    include: { lawyers: { take: 1, orderBy: { createdAt: "asc" } } },
  });
  const [year, month] = toLondon(new Date()).date.split("-").map(Number) as [number, number];
  const lastMonth =
    month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, "0")}`;
  let counter = 0;
  for (const firm of firms) {
    for (const day of ["12", "19"]) {
      counter++;
      const startsAt = new Date(fromLondon(`${lastMonth}-${day}`).getTime() + 11 * 3_600_000);
      const reference = `GAL-FREE${String(counter).padStart(4, "0")}`;
      await db.booking.create({
        data: {
          reference,
          firmId: firm.id,
          lawyerId: firm.lawyers[0]!.id,
          type: "scheduled",
          mode: "phone",
          status: "completed",
          source: "marketplace",
          startsAt,
          endsAt: new Date(startsAt.getTime() + 15 * 60_000),
          serviceName: "Free first call",
          clientName: `Sample Client ${counter}`,
          clientEmail: `sample.client${counter}@example.test`,
          clientPhone: `+4477009001${String(counter).padStart(2, "0")}`,
          tokenHash: hashToken(linkToken(config.jwtSecret, reference)),
          isNewClient: true,
          priceType: "free",
          pricePence: 0,
          chargedPence: 0,
          feeType: "new_client",
          feePence: 2500,
          applicationFeePence: 0,
          invoiceFeePence: 2500,
          feeStatus: "earned",
          cutoffHours: firm.cutoffHours,
          createdAt: new Date(startsAt.getTime() - 3 * 86_400_000),
          events: {
            create: [
              { firmId: firm.id, type: "booked", note: "Demo booking" },
              { firmId: firm.id, type: "completed", note: "Marked by the firm" },
            ],
          },
        },
      });
    }
  }
  if (firms[1]) {
    await db.firm.update({
      where: { id: firms[1].id },
      data: { stripePaymentMethodId: null, cardBrand: null, cardLast4: null },
    });
  }

  // The real invoice code, with the queue and the mail swapped for direct calls.
  const prisma = db as unknown as PrismaService;
  const queue = {
    register: () => undefined,
    every: () => undefined,
    add: (name: string, data: { id: string }) =>
      name === "invoice.pdf" ? invoices.writePdf(data.id) : Promise.resolve(),
  } as unknown as QueueService;
  const mail = { emailAll: () => Promise.resolve() } as unknown as NotificationsService;
  const invoices: InvoicesService = new InvoicesService(
    prisma,
    new StripeService(config),
    queue,
    new FilesService(prisma, config),
    new AuditService(prisma),
    mail,
    config,
  );
  await invoices.build();
  await invoices.chargeDue();

  // "Already my client" on the demo client's booking at the first firm.
  const appealed = await db.booking.findFirst({
    where: { firmId: firms[0]?.id, feeType: "new_client", feeStatus: "pending" },
    orderBy: { startsAt: "desc" },
  });
  const owner = await db.firmMember.findFirst({
    where: { firmId: firms[0]?.id, role: "owner" },
    select: { userId: true },
  });
  if (appealed && owner) {
    await db.feeAppeal.create({
      data: {
        bookingId: appealed.id,
        firmId: appealed.firmId,
        createdById: owner.userId,
        note: "We acted for this client on a visa extension in 2024. They found us again through the site.",
      },
    });
    await db.bookingEvent.create({
      data: {
        bookingId: appealed.id,
        firmId: appealed.firmId,
        type: "fee_appeal",
        note: "The firm said this person was already its client.",
      },
    });
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
