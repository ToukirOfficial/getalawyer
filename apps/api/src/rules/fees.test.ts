import { describe, expect, it } from "vitest";
import { decideFee, type FeeInput } from "./fees.js";

/** PRD defaults: 20%, £25 minimum, £1 processing fee. A £200 paid marketplace booking. */
const input = (over: Partial<FeeInput> = {}): FeeInput => ({
  source: "marketplace",
  isNewClient: true,
  priceType: "paid",
  pricePence: 20_000,
  chargedPence: 20_000,
  feePercent: 20,
  feeMinimumPence: 2500,
  processingFeePence: 100,
  ...over,
});

type Row = [string, Partial<FeeInput>, [string, number, number, number]];

const CASES: Row[] = [
  // name, input, [feeType, fee, application fee, invoice]
  ["new client, £200: 20% = £40", {}, ["new_client", 4000, 4000, 0]],
  [
    "new client, £125: 20% is exactly the £25 minimum",
    { pricePence: 12_500, chargedPence: 12_500 },
    ["new_client", 2500, 2500, 0],
  ],
  [
    "new client, £60: 20% is £12, the £25 minimum applies",
    { pricePence: 6000, chargedPence: 6000 },
    ["new_client", 2500, 2500, 0],
  ],
  [
    "new client, £20: the £25 fee is more than the price, £5 is invoiced",
    { pricePence: 2000, chargedPence: 2000 },
    ["new_client", 2500, 2000, 500],
  ],
  [
    "new client, free service: the £25 minimum goes on the invoice",
    { priceType: "free", pricePence: 0, chargedPence: 0 },
    ["new_client", 2500, 0, 2500],
  ],
  [
    "new client, £180 with a £50 deposit: 20% of the full price, £36",
    { priceType: "deposit", pricePence: 18_000, chargedPence: 5000 },
    ["new_client", 3600, 3600, 0],
  ],
  [
    "new client, £400 with a £50 deposit: £80 fee, £50 from the deposit, £30 invoiced",
    { priceType: "deposit", pricePence: 40_000, chargedPence: 5000 },
    ["new_client", 8000, 5000, 3000],
  ],
  [
    "new client, odd price: half a penny rounds up",
    { pricePence: 12_503, chargedPence: 12_503, feeMinimumPence: 0 },
    ["new_client", 2501, 2501, 0],
  ],
  ["returning client: no fee", { isNewClient: false }, ["none", 0, 0, 0]],
  [
    "returning client, free service: no fee",
    { isNewClient: false, priceType: "free", pricePence: 0, chargedPence: 0 },
    ["none", 0, 0, 0],
  ],
  ["firm link, paid: £1 processing fee", { source: "firm_link" }, ["processing", 100, 100, 0]],
  [
    "firm link, paid, client is new: still only the processing fee",
    { source: "firm_link", isNewClient: true },
    ["processing", 100, 100, 0],
  ],
  [
    "firm link, deposit: processing fee from the deposit",
    { source: "firm_link", priceType: "deposit", chargedPence: 5000 },
    ["processing", 100, 100, 0],
  ],
  [
    "firm link, free: nothing",
    { source: "firm_link", priceType: "free", pricePence: 0, chargedPence: 0 },
    ["none", 0, 0, 0],
  ],
  [
    "firm link, processing fee set to £0: nothing",
    { source: "firm_link", processingFeePence: 0 },
    ["none", 0, 0, 0],
  ],
  [
    "settings changed to 10% and £5",
    { feePercent: 10, feeMinimumPence: 500 },
    ["new_client", 2000, 2000, 0],
  ],
  [
    "settings changed to 0% and no minimum: nothing",
    { feePercent: 0, feeMinimumPence: 0 },
    ["none", 0, 0, 0],
  ],
];

describe("decideFee (PRD 5.8)", () => {
  it.each(CASES)("%s", (_name, over, [feeType, feePence, applicationFeePence, invoicePence]) => {
    expect(decideFee(input(over))).toEqual({
      feeType,
      feePence,
      applicationFeePence,
      invoicePence,
    });
  });

  it("never takes more from the payment than the client paid", () => {
    for (const [, over] of CASES) {
      const given = input(over);
      const fee = decideFee(given);
      expect(fee.applicationFeePence).toBeLessThanOrEqual(given.chargedPence);
      expect(fee.applicationFeePence + fee.invoicePence).toBe(fee.feePence);
    }
  });
});
