import { Injectable } from "@nestjs/common";

/** A type, not an interface, so it can be stored as JSON. */
export type SraOffice = {
  address: string;
  postcode: string;
  phone: string;
  email: string;
};

export interface SraFirm {
  sraNumber: string;
  name: string;
  authorised: boolean;
  /** Contact details from the register. Admin confirms a firm through these, never the applicant's. */
  offices: SraOffice[];
}

const office = (town: string, postcode: string, n: number): SraOffice => ({
  address: `${n} Example Street, ${town}`,
  postcode,
  phone: `+4420794600${String(n).padStart(2, "0")}`,
  email: `office${n}@register.example`,
});

/** Made-up firms for local work and tests. No real firm or number is used. */
export const TEST_REGISTER: SraFirm[] = [
  {
    sraNumber: "500001",
    name: "Harbour & Finch Solicitors",
    authorised: true,
    offices: [office("London", "EC1A 1BB", 11)],
  },
  {
    sraNumber: "500002",
    name: "Northgate Legal LLP",
    authorised: true,
    offices: [office("Manchester", "M1 1AE", 12)],
  },
  {
    sraNumber: "500003",
    name: "Calder Family Law",
    authorised: true,
    offices: [office("Leeds", "LS1 4DY", 13)],
  },
  {
    sraNumber: "500004",
    name: "Brightwater Law",
    authorised: true,
    offices: [office("Bristol", "BS1 4DJ", 14)],
  },
  {
    sraNumber: "500005",
    name: "Elm Court Solicitors",
    authorised: true,
    offices: [office("Birmingham", "B1 1BB", 15)],
  },
  {
    sraNumber: "500006",
    name: "Riverside Immigration Law",
    authorised: true,
    offices: [office("Cardiff", "CF10 1EP", 16)],
  },
  {
    sraNumber: "500009",
    name: "Old Mill Solicitors",
    authorised: false,
    offices: [office("York", "YO1 7HH", 19)],
  },
];

export interface SraSolicitor {
  sraNumber: string;
  name: string;
  practising: boolean;
  /** "SRA-regulated freelance solicitor": may open an individual account (PRD 5.10). */
  freelance: boolean;
  offices: SraOffice[];
}

/** Made-up solicitors for local work and tests. Numbers are SRA IDs; "SRA" in front is ignored. */
export const TEST_SOLICITORS: SraSolicitor[] = [
  {
    sraNumber: "700101",
    name: "Leo Finch",
    practising: true,
    freelance: false,
    offices: [office("London", "EC1A 1BB", 11)],
  },
  {
    sraNumber: "700102",
    name: "Amara Okoye",
    practising: true,
    freelance: false,
    offices: [office("London", "EC1A 1BB", 11)],
  },
  {
    sraNumber: "700201",
    name: "Tomasz Kowalski",
    practising: true,
    freelance: false,
    offices: [office("Manchester", "M1 1AE", 12)],
  },
  {
    sraNumber: "700301",
    name: "Priya Shah",
    practising: true,
    freelance: false,
    offices: [office("Leeds", "LS1 4DY", 13)],
  },
  {
    sraNumber: "700601",
    name: "Carys Lloyd",
    practising: true,
    freelance: false,
    offices: [office("Cardiff", "CF10 1EP", 16)],
  },
  {
    sraNumber: "800001",
    name: "Sam Freelance",
    practising: true,
    freelance: true,
    offices: [office("Sheffield", "S1 2HE", 21)],
  },
  {
    sraNumber: "800002",
    name: "Jo Freelance",
    practising: true,
    freelance: true,
    offices: [office("Nottingham", "NG1 5FS", 22)],
  },
  {
    sraNumber: "800003",
    name: "Ruth Freelance",
    practising: true,
    freelance: true,
    offices: [office("Bath", "BA1 1SU", 23)],
  },
  {
    sraNumber: "800009",
    name: "Lapsed Freelance",
    practising: false,
    freelance: true,
    offices: [office("Hull", "HU1 1HA", 29)],
  },
];

/** "SRA 700101", "sra700101" and "700101" are the same SRA ID. */
export const sraDigits = (number: string): string => number.trim().replace(/^SRA\s*/i, "");

/**
 * Looks a firm or solicitor up on the SRA register by number. It answers from the made-up
 * registers above; the nightly compliance job calls it for the daily sync. The live SRA data API
 * is connected once a key is given and its answers are checked against real entries.
 */
@Injectable()
export class SraService {
  lookup(sraNumber: string): Promise<SraFirm | null> {
    const n = sraDigits(sraNumber);
    return Promise.resolve(TEST_REGISTER.find((firm) => firm.sraNumber === n) ?? null);
  }

  lookupSolicitor(sraNumber: string): Promise<SraSolicitor | null> {
    const n = sraDigits(sraNumber);
    return Promise.resolve(TEST_SOLICITORS.find((person) => person.sraNumber === n) ?? null);
  }
}
