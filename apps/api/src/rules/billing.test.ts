import { describe, expect, it } from "vitest";
import { canAppeal, csvCell, invoiceNumber, invoicePeriod, nextAttemptAt } from "./billing.js";

describe("invoice period and number", () => {
  it("is the UK month before today", () => {
    expect(invoicePeriod(new Date("2026-12-01T09:00:00Z"))).toBe("2026-11");
    expect(invoicePeriod(new Date("2027-01-01T00:30:00Z"))).toBe("2026-12");
  });

  it("follows UK time at the turn of a summer month", () => {
    // 23:30 UTC on 31 July is already 1 August in the UK.
    expect(invoicePeriod(new Date("2026-07-31T23:30:00Z"))).toBe("2026-07");
    expect(invoicePeriod(new Date("2026-07-31T22:30:00Z"))).toBe("2026-06");
  });

  it("numbers invoices GAL-YYYYMM-0001", () => {
    expect(invoiceNumber("2026-11", 1)).toBe("GAL-202611-0001");
    expect(invoiceNumber("2026-11", 123)).toBe("GAL-202611-0123");
  });
});

describe("invoice retries", () => {
  const created = new Date("2026-12-01T03:00:00Z");

  it("tries again 3 and 7 days after the invoice date, then stops", () => {
    expect(nextAttemptAt(created, 1)).toEqual(new Date("2026-12-04T03:00:00Z"));
    expect(nextAttemptAt(created, 2)).toEqual(new Date("2026-12-08T03:00:00Z"));
    expect(nextAttemptAt(created, 3)).toBeNull();
    expect(nextAttemptAt(created, 9)).toBeNull();
  });
});

describe("already my client", () => {
  const base = {
    feeType: "new_client",
    feeStatus: "pending",
    bookedAt: new Date("2026-12-01T10:00:00Z"),
    hasAppeal: false,
    now: new Date("2026-12-10T10:00:00Z"),
  } as const;

  it("is open for a new-client fee within 14 days", () => {
    expect(canAppeal(base)).toBe(true);
    expect(canAppeal({ ...base, feeStatus: "earned" })).toBe(true);
    expect(canAppeal({ ...base, now: new Date("2026-12-15T10:00:00Z") })).toBe(true);
  });

  it("closes after 14 days, after one appeal, and when there is no fee to drop", () => {
    expect(canAppeal({ ...base, now: new Date("2026-12-15T10:00:01Z") })).toBe(false);
    expect(canAppeal({ ...base, hasAppeal: true })).toBe(false);
    expect(canAppeal({ ...base, feeStatus: "void" })).toBe(false);
    expect(canAppeal({ ...base, feeType: "processing" })).toBe(false);
    expect(canAppeal({ ...base, feeType: "none" })).toBe(false);
  });
});

describe("csv cells", () => {
  it("quotes commas, quotes and new lines", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell('Smith, "Sam"')).toBe('"Smith, ""Sam"""');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(12.5)).toBe("12.5");
  });

  it("stops a spreadsheet running a cell as a formula", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("+44 7700")).toBe("'+44 7700");
    expect(csvCell("-1")).toBe("'-1");
    expect(csvCell("@cmd")).toBe("'@cmd");
  });
});
