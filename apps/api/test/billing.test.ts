import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AdminInvoiceDto,
  AppealRowDto,
  BookingDetailDto,
  FirmDashboardDto,
  FirmInvoicesDto,
  Page,
} from "@gal/shared";
import { InvoicesService } from "../src/billing/invoices.service.js";
import { marketFirm } from "../src/directory/directory.service.js";
import type { Prisma } from "../src/generated/prisma/client.js";
import {
  addMember,
  type Browser,
  createTestApp,
  type Firm,
  type Joined,
  ORIGIN,
  platformUser,
  signUpFirm,
  type TestApp,
  unique,
} from "./app.js";

const DAY = 86_400_000;

let t: TestApp;
let invoices: InvoicesService;
let firm: Firm;
let other: Firm;
let firmAdmin: Joined;
let lawyer: Joined;
let admin: Browser;
let support: Browser;
let lawyerId: string;
let otherLawyerId: string;

const post = (browser: Browser, path: string, body?: object) =>
  browser
    .post(path)
    .set("Origin", ORIGIN)
    .send(body ?? {});

/** A moment well inside last month, so the booking belongs on the invoice built today. */
const lastMonth = (): Date => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15, 10, 0));
};

let slot = 0;
/** A booking written straight to the database: the booking flow has its own tests. */
async function booking(
  firmId: string,
  forLawyer: string,
  data: Partial<Prisma.BookingUncheckedCreateInput> = {},
) {
  slot++;
  const startsAt =
    (data.startsAt as Date | undefined) ?? new Date(lastMonth().getTime() + slot * 3_600_000);
  return t.db.booking.create({
    data: {
      reference: `GAL-T${unique("B")}`,
      firmId,
      lawyerId: forLawyer,
      type: "scheduled",
      mode: "phone",
      status: "completed",
      source: "marketplace",
      endsAt: new Date(startsAt.getTime() + 30 * 60_000),
      serviceName: "First consultation",
      clientName: "Chris Client",
      clientEmail: `${unique("client")}@example.test`,
      clientPhone: `07700 9${String(10000 + slot)}`,
      tokenHash: randomBytes(16).toString("hex"),
      isNewClient: true,
      priceType: "free",
      pricePence: 0,
      chargedPence: 0,
      feeType: "new_client",
      feePence: 2500,
      applicationFeePence: 0,
      invoiceFeePence: 2500,
      feeStatus: "earned",
      ...data,
      startsAt,
    },
  });
}

const giveCard = (firmId: string) =>
  t.db.firm.update({
    where: { id: firmId },
    data: { stripeCustomerId: `cus_test_${firmId}`, stripePaymentMethodId: "pm_test" },
  });

const firmInvoices = async (browser: Browser): Promise<FirmInvoicesDto> =>
  (await browser.get("/api/portal/invoices").expect(200)).body as FirmInvoicesDto;

beforeAll(async () => {
  t = await createTestApp();
  invoices = t.app.get(InvoicesService);
  firm = await signUpFirm(t, "500001");
  other = await signUpFirm(t, "500002");
  firmAdmin = await addMember(t, firm, "firm_admin");
  lawyer = await addMember(t, firm, "lawyer");
  const otherLawyer = await addMember(t, other, "lawyer");
  admin = await platformUser(t, "admin");
  support = await platformUser(t, "support");
  lawyerId = (await t.db.lawyerProfile.findFirstOrThrow({ where: { memberId: lawyer.memberId } }))
    .id;
  otherLawyerId = (
    await t.db.lawyerProfile.findFirstOrThrow({ where: { memberId: otherLawyer.memberId } })
  ).id;
});

afterAll(async () => {
  await t.close();
});

describe("monthly invoices", () => {
  let invoiceId: string;

  it("puts last month's earned invoice fees on one invoice per firm, once", async () => {
    await giveCard(firm.firmId);
    const free = await booking(firm.firmId, lawyerId);
    // £60 paid with a £25 fee taken from the payment: nothing left to invoice.
    await booking(firm.firmId, lawyerId, {
      priceType: "paid",
      pricePence: 6000,
      chargedPence: 6000,
      applicationFeePence: 2500,
      invoiceFeePence: 0,
    });
    // £20 paid, £25 minimum fee: £5 is invoiced.
    await booking(firm.firmId, lawyerId, {
      priceType: "paid",
      pricePence: 2000,
      chargedPence: 2000,
      applicationFeePence: 2000,
      invoiceFeePence: 500,
    });
    // Not owed: still pending, void, and one that ends this month.
    await booking(firm.firmId, lawyerId, { status: "confirmed", feeStatus: "pending" });
    await booking(firm.firmId, lawyerId, { status: "cancelled", feeStatus: "void" });
    await booking(firm.firmId, lawyerId, { startsAt: new Date(Date.now() - 60_000) });

    expect(await invoices.build()).toBe(1);
    expect(await invoices.build()).toBe(0);

    const all = await t.db.invoice.findMany({ include: { lines: true } });
    expect(all).toHaveLength(1);
    const [invoice] = all;
    invoiceId = invoice!.id;
    expect(invoice!.firmId).toBe(firm.firmId);
    expect(invoice!.totalPence).toBe(3000);
    expect(invoice!.number).toMatch(/^GAL-\d{6}-0001$/);
    expect(invoice!.status).toBe("due");
    expect(invoice!.lines.map((line) => line.amountPence).sort()).toEqual([2500, 500]);
    expect(invoice!.lines.some((line) => line.bookingId === free.id)).toBe(true);
  });

  it("charges the card on file and writes the PDF", async () => {
    await invoices.chargeDue();
    const invoice = await t.db.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    expect(invoice.status).toBe("paid");
    expect(invoice.attempts).toBe(1);
    expect(invoice.paidAt).not.toBeNull();
    expect(invoice.pdfFileId).not.toBeNull();
    // Paid invoices are left alone.
    await invoices.charge(invoiceId);
    expect((await t.db.invoice.findUniqueOrThrow({ where: { id: invoiceId } })).attempts).toBe(1);
  });

  it("shows invoices to the owner only, and never another firm's", async () => {
    const mine = await firmInvoices(firm.owner);
    expect(mine.hidden).toBe(false);
    expect(mine.invoices).toHaveLength(1);
    expect(mine.invoices[0]).toMatchObject({ status: "paid", totalPence: 3000, pdfReady: true });
    // The booking that ends this month is still to come.
    expect(mine.comingPence).toBe(2500);

    const pdf = await firm.owner.get(`/api/portal/invoices/${invoiceId}/pdf`).expect(200);
    expect(pdf.headers["content-type"]).toContain("application/pdf");

    await firmAdmin.browser.get("/api/portal/invoices").expect(403);
    await lawyer.browser.get("/api/portal/invoices").expect(403);
    await firmAdmin.browser.get(`/api/portal/invoices/${invoiceId}/pdf`).expect(403);
    expect((await firmInvoices(other.owner)).invoices).toHaveLength(0);
    await other.owner.get(`/api/portal/invoices/${invoiceId}/pdf`).expect(404);

    // The stored PDF is not reachable through the general file link either.
    const { pdfFileId } = await t.db.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    await firm.owner.get(`/api/files/${pdfFileId}`).expect(200);
    await firmAdmin.browser.get(`/api/files/${pdfFileId}`).expect(404);
    await lawyer.browser.get(`/api/files/${pdfFileId}`).expect(404);
    await other.owner.get(`/api/files/${pdfFileId}`).expect(404);
  });

  it("retries on day 3 and day 7, then hides the firm until it pays", async () => {
    // The other firm has no card on file.
    await booking(other.firmId, otherLawyerId);
    const start = new Date();
    expect(await invoices.build(start)).toBe(1);
    const { id, createdAt } = await t.db.invoice.findFirstOrThrow({
      where: { firmId: other.firmId },
    });
    const read = () => t.db.invoice.findUniqueOrThrow({ where: { id } });
    const hidden = async () =>
      (await t.db.firm.findUniqueOrThrow({ where: { id: other.firmId } })).feesOverdue;

    await invoices.chargeDue(start);
    let invoice = await read();
    expect(invoice).toMatchObject({ status: "due", attempts: 1 });
    expect(invoice.lastError).toContain("no card");
    expect(invoice.nextAttemptAt).toEqual(new Date(createdAt.getTime() + 3 * DAY));

    // Nothing happens before the retry day.
    await invoices.chargeDue(new Date(createdAt.getTime() + 2 * DAY));
    expect((await read()).attempts).toBe(1);

    await invoices.chargeDue(new Date(createdAt.getTime() + 3 * DAY));
    invoice = await read();
    expect(invoice).toMatchObject({ status: "due", attempts: 2 });
    expect(invoice.nextAttemptAt).toEqual(new Date(createdAt.getTime() + 7 * DAY));
    expect(await hidden()).toBe(false);

    await invoices.chargeDue(new Date(createdAt.getTime() + 7 * DAY));
    invoice = await read();
    expect(invoice).toMatchObject({ status: "unpaid", attempts: 3, nextAttemptAt: null });
    expect(await hidden()).toBe(true);
    expect(
      await t.db.firm.count({ where: { id: other.firmId, ...marketFirm, status: "draft" } }),
    ).toBe(0);
    expect((await firmInvoices(other.owner)).hidden).toBe(true);

    // The job leaves an unpaid invoice alone: a person has to act.
    await invoices.chargeDue(new Date(createdAt.getTime() + 30 * DAY));
    expect((await read()).attempts).toBe(3);

    // Support reads; only a platform admin retries or marks paid.
    const list = (await support.get("/api/admin/invoices?status=unpaid").expect(200))
      .body as Page<AdminInvoiceDto>;
    expect(list.items.map((item) => item.id)).toEqual([id]);
    expect(list.items[0]!.firm).toMatchObject({ hasCard: false, hidden: true });
    await post(support, `/api/admin/invoices/${id}/retry`).expect(403);
    await post(support, `/api/admin/invoices/${id}/mark-paid`).expect(403);
    await post(firm.owner, `/api/admin/invoices/${id}/retry`).expect(403);

    // A retry with still no card stays unpaid; with a card it is paid and the firm is back.
    const failed = (await post(admin, `/api/admin/invoices/${id}/retry`).expect(200))
      .body as AdminInvoiceDto;
    expect(failed.status).toBe("unpaid");
    await giveCard(other.firmId);
    const paid = (await post(admin, `/api/admin/invoices/${id}/retry`).expect(200))
      .body as AdminInvoiceDto;
    expect(paid).toMatchObject({ status: "paid", paidByHand: false });
    expect(await hidden()).toBe(false);
    await post(admin, `/api/admin/invoices/${id}/retry`).expect(409);
    await post(admin, `/api/admin/invoices/${id}/mark-paid`).expect(409);
  });

  it("lets a platform admin mark an invoice paid by hand", async () => {
    const invoice = await t.db.invoice.create({
      data: {
        firmId: other.firmId,
        number: "GAL-202001-0001",
        period: "2020-01",
        totalPence: 2500,
        status: "unpaid",
        attempts: 3,
      },
    });
    await t.db.firm.update({ where: { id: other.firmId }, data: { feesOverdue: true } });
    const body = (await post(admin, `/api/admin/invoices/${invoice.id}/mark-paid`).expect(200))
      .body as AdminInvoiceDto;
    expect(body).toMatchObject({ status: "paid", paidByHand: true });
    expect((await t.db.firm.findUniqueOrThrow({ where: { id: other.firmId } })).feesOverdue).toBe(
      false,
    );
    expect(
      await t.db.auditLog.count({ where: { action: "invoice.mark_paid", entityId: invoice.id } }),
    ).toBe(1);
  });
});

describe("already my client", () => {
  const appeal = (browser: Browser, id: string, note = "She has been our client since 2019.") =>
    post(browser, `/api/portal/bookings/${id}/appeal`, { note });
  const appeals = async (browser: Browser): Promise<AppealRowDto[]> =>
    ((await browser.get("/api/admin/appeals").expect(200)).body as Page<AppealRowDto>).items;
  const decide = (browser: Browser, id: string, accept: boolean) =>
    post(browser, `/api/admin/appeals/${id}/decision`, {
      accept,
      reason: accept ? "Earlier booking found." : "No sign of an earlier matter.",
    });
  const soon = () => new Date(Date.now() + (3 + slot) * DAY);

  it("is for the firm's managers, on their own new-client fee, within 14 days, once", async () => {
    const mine = await booking(firm.firmId, lawyerId, {
      status: "confirmed",
      feeStatus: "pending",
      startsAt: soon(),
    });
    const detail = (await firm.owner.get(`/api/portal/bookings/${mine.id}`).expect(200))
      .body as BookingDetailDto;
    expect(detail).toMatchObject({ canAppeal: true, appeal: null });

    await appeal(lawyer.browser, mine.id).expect(403);
    await appeal(other.owner, mine.id).expect(404);
    await appeal(firm.owner, mine.id, "short").expect(422);
    const after = (await appeal(firmAdmin.browser, mine.id).expect(200)).body as BookingDetailDto;
    expect(after.canAppeal).toBe(false);
    expect(after.appeal).toMatchObject({ status: "pending" });
    await appeal(firm.owner, mine.id).expect(409);

    const old = await booking(firm.firmId, lawyerId, {
      createdAt: new Date(Date.now() - 15 * DAY),
    });
    await appeal(firm.owner, old.id).expect(409);
    const processing = await booking(firm.firmId, lawyerId, {
      source: "firm_link",
      feeType: "processing",
      feePence: 100,
      invoiceFeePence: 0,
      startsAt: soon(),
    });
    await appeal(firm.owner, processing.id).expect(409);
    const noFee = await booking(firm.firmId, lawyerId, {
      feeType: "none",
      feePence: 0,
      invoiceFeePence: 0,
      feeStatus: "void",
      startsAt: soon(),
    });
    await appeal(firm.owner, noFee.id).expect(409);
  });

  it("accepted: the fee is dropped, the part taken from the payment goes back, once", async () => {
    const client = { clientEmail: "returning@example.test", clientPhone: "07700 955001" };
    await booking(firm.firmId, lawyerId, { ...client, status: "cancelled", feeStatus: "void" });
    const paid = await booking(firm.firmId, lawyerId, {
      ...client,
      status: "confirmed",
      feeStatus: "pending",
      priceType: "paid",
      pricePence: 6000,
      chargedPence: 6000,
      applicationFeePence: 2500,
      invoiceFeePence: 0,
      startsAt: soon(),
    });
    await t.db.payment.create({
      data: {
        bookingId: paid.id,
        firmId: firm.firmId,
        stripePaymentIntentId: `pi_standin_${unique("p")}`,
        amountPence: 6000,
        applicationFeePence: 2500,
      },
    });
    await appeal(firm.owner, paid.id).expect(200);

    const row = (await appeals(support)).find((item) => item.booking.id === paid.id)!;
    expect(row.matches).toHaveLength(1);
    expect(row.matches[0]).toMatchObject({ status: "cancelled", sameEmail: true, samePhone: true });

    await decide(support, row.id, true).expect(403);
    await decide(firm.owner, row.id, true).expect(403);
    const decided = (await decide(admin, row.id, true).expect(200)).body as AppealRowDto;
    expect(decided.status).toBe("accepted");
    await decide(admin, row.id, true).expect(409);
    await decide(admin, row.id, false).expect(409);

    const after = await t.db.booking.findUniqueOrThrow({
      where: { id: paid.id },
      include: { payment: true },
    });
    expect(after).toMatchObject({ feeType: "none", feeStatus: "void", isNewClient: false });
    expect(after.payment!.feeReversedPence).toBe(2500);
    expect(
      await t.db.auditLog.count({ where: { action: "appeal.accept", entityId: row.id } }),
    ).toBe(1);

    // Marking the appointment attended later does not bring the fee back.
    await t.db.booking.update({
      where: { id: paid.id },
      data: {
        startsAt: new Date(Date.now() - 3_600_000),
        endsAt: new Date(Date.now() - 1_800_000),
      },
    });
    await post(firm.owner, `/api/portal/bookings/${paid.id}/outcome`, {
      outcome: "attended",
    }).expect(200);
    expect((await t.db.booking.findUniqueOrThrow({ where: { id: paid.id } })).feeStatus).toBe(
      "void",
    );
  });

  it("rejected: the fee stays", async () => {
    const mine = await booking(firm.firmId, lawyerId, {
      status: "confirmed",
      feeStatus: "pending",
      startsAt: soon(),
    });
    await appeal(firm.owner, mine.id).expect(200);
    const row = (await appeals(admin)).find((item) => item.booking.id === mine.id)!;
    expect((await decide(admin, row.id, false).expect(200)).body).toMatchObject({
      status: "rejected",
    });
    const after = await t.db.booking.findUniqueOrThrow({ where: { id: mine.id } });
    expect(after).toMatchObject({ feeType: "new_client", feeStatus: "pending", isNewClient: true });
  });

  it("accepted after invoicing: an open invoice shrinks, a paid one becomes a credit", async () => {
    const third = await signUpFirm(t, "500003");
    const thirdLawyer = await addMember(t, third, "lawyer");
    const thirdLawyerId = (
      await t.db.lawyerProfile.findFirstOrThrow({ where: { memberId: thirdLawyer.memberId } })
    ).id;
    const recent = { createdAt: new Date(Date.now() - 5 * DAY) };
    const first = await booking(third.firmId, thirdLawyerId, recent);
    const second = await booking(third.firmId, thirdLawyerId, recent);
    expect(await invoices.build()).toBe(1);
    const invoice = await t.db.invoice.findFirstOrThrow({ where: { firmId: third.firmId } });
    expect(invoice.totalPence).toBe(5000);

    // Not paid yet: the invoice drops to £25.
    await appeal(third.owner, first.id).expect(200);
    let row = (await appeals(admin)).find((item) => item.booking.id === first.id)!;
    await decide(admin, row.id, true).expect(200);
    expect((await t.db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).totalPence).toBe(
      2500,
    );

    // Paid: the £25 waits as a credit and comes off the next invoice.
    await giveCard(third.firmId);
    await invoices.charge(invoice.id);
    expect((await t.db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe(
      "paid",
    );
    await appeal(third.owner, second.id).expect(200);
    row = (await appeals(admin)).find((item) => item.booking.id === second.id)!;
    await decide(admin, row.id, true).expect(200);
    expect((await t.db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).totalPence).toBe(
      2500,
    );
    const waiting = await t.db.invoiceLine.findMany({
      where: { firmId: third.firmId, invoiceId: null },
    });
    expect(waiting.map((line) => line.amountPence)).toEqual([-2500]);

    // Next month: £75 of new fees less the £25 credit.
    for (let i = 0; i < 3; i++) await booking(third.firmId, thirdLawyerId);
    const nextMonth = new Date(Date.now() + 32 * DAY);
    expect(await invoices.build(nextMonth)).toBeGreaterThanOrEqual(1);
    const next = await t.db.invoice.findFirstOrThrow({
      where: { firmId: third.firmId, id: { not: invoice.id } },
    });
    expect(next.totalPence).toBe(5000);
  });
});

describe("dashboard and export", () => {
  it("counts this month's appointments for the firm's managers only", async () => {
    const fourth = await signUpFirm(t, "500004");
    const member = await addMember(t, fourth, "lawyer");
    const profile = await t.db.lawyerProfile.findFirstOrThrow({
      where: { memberId: member.memberId },
    });
    const now = new Date();
    const paid = await booking(fourth.firmId, profile.id, {
      startsAt: now,
      priceType: "paid",
      pricePence: 6000,
      chargedPence: 6000,
      applicationFeePence: 2500,
      invoiceFeePence: 0,
    });
    await t.db.payment.create({
      data: {
        bookingId: paid.id,
        firmId: fourth.firmId,
        stripePaymentIntentId: `pi_standin_${unique("p")}`,
        amountPence: 6000,
        applicationFeePence: 2500,
        refundedPence: 1000,
      },
    });
    await booking(fourth.firmId, profile.id, {
      startsAt: new Date(now.getTime() + 60_000),
      source: "firm_link",
      isNewClient: false,
      feeType: "none",
      feePence: 0,
      invoiceFeePence: 0,
      feeStatus: "void",
      clientName: "=cmd()",
    });
    await booking(fourth.firmId, profile.id, {
      startsAt: new Date(now.getTime() + 120_000),
      status: "cancelled",
      feeStatus: "void",
    });

    const body = (await fourth.owner.get("/api/portal/dashboard").expect(200))
      .body as FirmDashboardDto;
    expect(body).toMatchObject({ bookings: 2, incomePence: 5000, newClients: 1, feesPence: 2500 });
    expect(body.bySource).toEqual([
      { source: "marketplace", bookings: 1, incomePence: 5000 },
      { source: "firm_link", bookings: 1, incomePence: 0 },
    ]);
    expect(body.days.reduce((sum, day) => sum + day.bookings, 0)).toBe(2);
    await member.browser.get("/api/portal/dashboard").expect(403);

    const today = now.toISOString().slice(0, 10);
    const from = new Date(now.getTime() - DAY).toISOString().slice(0, 10);
    const to = new Date(now.getTime() + DAY).toISOString().slice(0, 10);
    const csv = await fourth.owner
      .get(`/api/portal/export/bookings?from=${from}&to=${to}`)
      .expect(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.headers["content-disposition"]).toContain("attachment");
    const lines = csv.text.trim().split("\r\n");
    // Header and the firm's three bookings, cancelled included. Nothing from another firm.
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain("Reference,Date,Time,Status");
    expect(csv.text).toContain(paid.reference);
    expect(csv.text).toContain("'=cmd()");
    expect(csv.text).not.toContain(",=cmd()");
    expect(today >= from && today <= to).toBe(true);

    await member.browser.get(`/api/portal/export/bookings?from=${from}&to=${to}`).expect(403);
    await fourth.owner.get(`/api/portal/export/bookings?from=${to}&to=${from}`).expect(422);
    await fourth.owner.get("/api/portal/export/bookings?from=2020-01-01&to=2026-01-01").expect(422);
    await fourth.owner.get("/api/portal/export/bookings?from=yesterday&to=today").expect(422);
  });
});
