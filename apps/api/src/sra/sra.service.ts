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

/**
 * Looks a firm up on the SRA register by its SRA number. It answers from the made-up register
 * above; the nightly compliance job calls it for the daily sync. The live SRA data API is
 * connected once a key is given and its answers are checked against real entries.
 */
@Injectable()
export class SraService {
  lookup(sraNumber: string): Promise<SraFirm | null> {
    return Promise.resolve(TEST_REGISTER.find((firm) => firm.sraNumber === sraNumber) ?? null);
  }
}
