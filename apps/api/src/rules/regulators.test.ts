import { describe, expect, it } from "vitest";
import {
  accountAllowed,
  adviserProblem,
  areaAllowed,
  canDeliver,
  type Practitioner,
  registerLink,
  serviceProblem,
  type ServiceFacts,
} from "./regulators.js";

const who = (over: Partial<Practitioner> = {}): Practitioner => ({
  regulator: "sra",
  iaaLevel: null,
  iaaCategories: [],
  immigrationAuthorised: false,
  ...over,
});
const IMMIGRATION = { immigration: true, blocked: false };
const FAMILY = { immigration: false, blocked: false };
const INJURY = { immigration: false, blocked: true };
const service = (over: Partial<ServiceFacts> = {}): ServiceFacts => ({
  area: IMMIGRATION,
  requiredIaaLevel: 2,
  iaaCategory: "immigration",
  ...over,
});
const iaa2 = who({ regulator: "iaa", iaaLevel: 2, iaaCategories: ["immigration"] });

describe("registerLink (S-22)", () => {
  const CASES: [Parameters<typeof registerLink>, string, boolean][] = [
    [
      ["sra", "500001", "organisation"],
      "https://www.sra.org.uk/consumers/register/organisation/?sraNumber=500001",
      true,
    ],
    [
      ["sra", "SRA700101", "person"],
      "https://www.sra.org.uk/consumers/register/person/?sraNumber=700101",
      true,
    ],
    [
      ["bsb", "BSB123", "person"],
      "https://www.barstandardsboard.org.uk/for-the-public/search-a-barristers-record/the-barristers-register.html",
      false,
    ],
    [["cilex", "123456", "person"], "https://crlportal.cilexgroup.org.uk/CRL-Directory", false],
    [
      ["iaa", "F201900001", "organisation"],
      "https://portal.immigrationadviceauthority.gov.uk/s/adviser-register",
      false,
    ],
  ];
  for (const [args, url, direct] of CASES) {
    it(`${args[0]} ${args[1]}`, () => {
      expect(registerLink(...args)).toEqual({ url, direct });
    });
  }
});

describe("accountAllowed (S-23, PRD 5.10 table)", () => {
  const CASES: [Parameters<typeof accountAllowed>, boolean][] = [
    [["sra", "firm"], true],
    [["sra", "individual"], true],
    [["bsb", "firm"], false],
    [["bsb", "individual"], true],
    [["cilex", "firm"], true],
    [["cilex", "individual"], true],
    [["iaa", "firm"], true],
    [["iaa", "individual"], false],
  ];
  for (const [args, expected] of CASES) {
    it(`${args[0]} ${args[1]} → ${expected}`, () => expect(accountAllowed(...args)).toBe(expected));
  }
});

describe("areaAllowed", () => {
  const CASES: [string, Practitioner, typeof FAMILY, boolean][] = [
    ["solicitor, family", who(), FAMILY, true],
    ["solicitor, immigration", who(), IMMIGRATION, true],
    ["anyone, personal injury (blocked)", who(), INJURY, false],
    ["IAA, immigration", iaa2, IMMIGRATION, true],
    ["IAA, family", iaa2, FAMILY, false],
    ["CILEx, family", who({ regulator: "cilex" }), FAMILY, true],
  ];
  for (const [name, p, area, expected] of CASES) {
    it(name, () => expect(areaAllowed(p, area)).toBe(expected));
  }
});

describe("canDeliver", () => {
  const CASES: [string, Practitioner, ServiceFacts, boolean][] = [
    ["solicitor, immigration level 2", who(), service(), true],
    ["barrister, immigration", who({ regulator: "bsb" }), service(), true],
    ["IAA level 2, level 2 service", iaa2, service(), true],
    ["IAA level 2, level 3 service", iaa2, service({ requiredIaaLevel: 3 }), false],
    [
      "IAA level 3, level 1 service",
      who({ ...iaa2, iaaLevel: 3 }),
      service({ requiredIaaLevel: 1 }),
      true,
    ],
    [
      "IAA immigration only, asylum service",
      iaa2,
      service({ iaaCategory: "asylum_protection" }),
      false,
    ],
    [
      "IAA, family service",
      iaa2,
      service({ area: FAMILY, requiredIaaLevel: null, iaaCategory: null }),
      false,
    ],
    ["CILEx without immigration authorisation", who({ regulator: "cilex" }), service(), false],
    [
      "CILEx with immigration authorisation",
      who({ regulator: "cilex", immigrationAuthorised: true }),
      service(),
      true,
    ],
    [
      "CILEx, family service",
      who({ regulator: "cilex" }),
      service({ area: FAMILY, requiredIaaLevel: null, iaaCategory: null }),
      true,
    ],
  ];
  for (const [name, p, s, expected] of CASES) {
    it(name, () => expect(canDeliver(p, s)).toBe(expected));
  }
});

describe("serviceProblem", () => {
  const CASES: [string, Practitioner, ServiceFacts, string | null][] = [
    ["SRA firm, immigration with level and category", who(), service(), null],
    [
      "SRA firm, family",
      who(),
      service({ area: FAMILY, requiredIaaLevel: null, iaaCategory: null }),
      null,
    ],
    [
      "immigration without a level",
      who(),
      service({ requiredIaaLevel: null }),
      "Immigration and asylum services need a required IAA level and category.",
    ],
    [
      "family with a level",
      who(),
      service({ area: FAMILY }),
      "Only immigration and asylum services have an IAA level and category.",
    ],
    [
      "blocked area",
      who(),
      service({ area: INJURY, requiredIaaLevel: null, iaaCategory: null }),
      "This area of law cannot be offered on Get A Lawyer.",
    ],
    [
      "IAA firm, family",
      iaa2,
      service({ area: FAMILY, requiredIaaLevel: null, iaaCategory: null }),
      "IAA-registered firms can offer immigration and asylum services only.",
    ],
    ["IAA level 2 firm, level 2 service", iaa2, service(), null],
    [
      "IAA level 2 firm, level 3 service",
      iaa2,
      service({ requiredIaaLevel: 3 }),
      "Your firm is registered at IAA level 2, so it cannot offer a level 3 service.",
    ],
    [
      "IAA firm, category it lacks",
      iaa2,
      service({ iaaCategory: "asylum_protection" }),
      "Your firm is not registered with the IAA for this category.",
    ],
  ];
  for (const [name, firm, s, expected] of CASES) {
    it(name, () => expect(serviceProblem(firm, s)).toBe(expected));
  }
});

describe("adviserProblem", () => {
  const CASES: [string, Practitioner, Practitioner, string | null][] = [
    ["solicitor in an SRA firm", who(), who(), null],
    ["IAA adviser within the firm's level", iaa2, who({ ...iaa2, iaaLevel: 1 }), null],
    [
      "IAA adviser above the firm's level",
      iaa2,
      who({ ...iaa2, iaaLevel: 3 }),
      "The firm is registered at IAA level 2; an adviser cannot be above it.",
    ],
    [
      "IAA adviser with a category the firm lacks",
      iaa2,
      who({ ...iaa2, iaaCategories: ["asylum_protection"] }),
      "An adviser's categories must be ones the firm is registered for.",
    ],
    [
      "IAA adviser without a level",
      iaa2,
      who({ regulator: "iaa" }),
      "Enter your IAA level and at least one category.",
    ],
  ];
  for (const [name, firm, lawyer, expected] of CASES) {
    it(name, () => expect(adviserProblem(firm, lawyer)).toBe(expected));
  }
});
