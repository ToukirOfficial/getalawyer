import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  BookingDetailDto,
  BookingRowDto,
  CheckoutDto,
  ClientBookingDto,
  MyDayDto,
  Page,
  SlotDto,
} from "@gal/shared";
import {
  addMember,
  createTestApp,
  type Firm,
  type Joined,
  ORIGIN,
  signUpFirm,
  type TestApp,
  unique,
} from "./app.js";

let t: TestApp;
let firm: Firm;
let other: Firm;
let lawyer: Joined;
let secondLawyer: Joined;
let lawyerId: string;
let secondLawyerId: string;
let slug: string;
let otherSlug: string;
/** £60 paid video call with the first lawyer. */
let paidId: string;
/** Free 15-minute phone call with the first lawyer. */
let freeId: string;
/** £180 with a £50 deposit, in person, either lawyer. */
let depositId: string;
/** £60 family (crisis area) call with the second lawyer. */
let familyId: string;

let phoneCounter = 100;
const person = () => ({
  name: "Chris Client",
  email: `${unique("client")}@example.test`,
  phone: `07700 900${phoneCounter++}`,
});

const post = (path: string, body?: object) =>
  t
    .browser()
    .post(path)
    .set("Origin", ORIGIN)
    .send(body ?? {});

const freeSlots = async (serviceId: string, forLawyer?: string): Promise<SlotDto[]> => {
  const query = `serviceId=${serviceId}${forLawyer ? `&lawyerId=${forLawyer}` : ""}&days=7`;
  const response = await t.browser().get(`/api/public/firms/${slug}/slots?${query}`).expect(200);
  return response.body as SlotDto[];
};

const order = (serviceId: string, start: string, over: object = {}) => ({
  serviceId,
  mode: "video",
  start,
  acceptTerms: true,
  ...person(),
  ...over,
});

/** Starts a booking for the next free slot and, when there is something to pay, pays it. */
const book = async (serviceId: string, over: object = {}) => {
  const [slot] = await freeSlots(serviceId);
  const started = await post(
    `/api/public/firms/${slug}/checkouts`,
    order(serviceId, slot!.start, over),
  ).expect(201);
  const checkout = started.body as CheckoutDto;
  let token = checkout.bookingToken;
  if (!token) {
    const confirmed = await post(`/api/public/checkouts/${checkout.checkoutId}/confirm`).expect(
      200,
    );
    token = (confirmed.body as { token: string }).token;
  }
  const page = await t.browser().get(`/api/public/bookings/${token}`).expect(200);
  const client = page.body as ClientBookingDto;
  const booking = await t.db.booking.findUniqueOrThrow({
    where: { reference: client.reference },
    include: { payment: true },
  });
  return { slot: slot!, checkout, token, client, booking };
};

beforeAll(async () => {
  t = await createTestApp();
  firm = await signUpFirm(t, "500001");
  other = await signUpFirm(t, "500002");
  lawyer = await addMember(t, firm, "lawyer");
  secondLawyer = await addMember(t, firm, "lawyer");
  const otherLawyer = await addMember(t, other, "lawyer");
  const profile = (member: Joined) =>
    t.db.lawyerProfile.findFirstOrThrow({ where: { memberId: member.memberId } });
  lawyerId = (await profile(lawyer)).id;
  secondLawyerId = (await profile(secondLawyer)).id;
  const otherLawyerId = (await profile(otherLawyer)).id;
  const immigration = await t.db.areaOfLaw.findFirstOrThrow({ where: { slug: "immigration" } });
  const family = await t.db.areaOfLaw.findFirstOrThrow({ where: { slug: "family" } });

  // Both firms are approved, can be paid, have an office and work 08:00 to 18:00 every day.
  for (const one of [firm, other]) {
    await t.db.firm.update({
      where: { id: one.firmId },
      data: { status: "approved", stripeAccountId: `acct_test_${one.firmId}`, payoutsReady: true },
    });
    await t.db.firmArea.createMany({
      data: [immigration.id, family.id].map((areaId) => ({ firmId: one.firmId, areaId })),
    });
    await t.db.office.create({
      data: { firmId: one.firmId, line1: "1 High Street", town: "Leeds", postcode: "LS1 1AA" },
    });
  }
  await t.db.lawyerProfile.updateMany({ data: { status: "approved" } });
  for (const [firmId, id] of [
    [firm.firmId, lawyerId],
    [firm.firmId, secondLawyerId],
    [other.firmId, otherLawyerId],
  ] as const) {
    await t.db.workingHours.createMany({
      data: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        firmId,
        lawyerId: id,
        weekday,
        startMinute: 480,
        endMinute: 1080,
      })),
    });
  }
  const firms = await t.db.firm.findMany({ select: { id: true, slug: true } });
  slug = firms.find((row) => row.id === firm.firmId)!.slug;
  otherSlug = firms.find((row) => row.id === other.firmId)!.slug;

  const service = async (body: object) => {
    const response = await firm.owner
      .post("/api/portal/services")
      .set("Origin", ORIGIN)
      .send({
        areaId: immigration.id,
        description: "A first talk about your situation.",
        included: "One call.",
        durationMinutes: 30,
        modes: ["video"],
        lawyerIds: [lawyerId],
        ...body,
      })
      .expect(201);
    return (response.body as { id: string }).id;
  };
  paidId = await service({ name: "First consultation", priceType: "paid", pricePence: 6000 });
  freeId = await service({
    name: "Free intro call",
    priceType: "free",
    pricePence: 0,
    durationMinutes: 15,
    modes: ["phone", "video"],
  });
  depositId = await service({
    name: "Full review",
    priceType: "deposit",
    pricePence: 18_000,
    depositPence: 5000,
    durationMinutes: 60,
    modes: ["in_person"],
    lawyerIds: [lawyerId, secondLawyerId],
  });
  familyId = await service({
    name: "Family first call",
    areaId: family.id,
    priceType: "paid",
    pricePence: 6000,
    lawyerIds: [secondLawyerId],
  });
});
afterAll(() => t.close());

describe("booking and paying", () => {
  it("a free service is booked at once, with no payment, and the fee goes on the invoice", async () => {
    const who = person();
    const { checkout, booking, client } = await book(freeId, { mode: "phone", ...who });
    expect(checkout).toMatchObject({ payPence: 0, clientSecret: null });
    expect(checkout.bookingToken).toBeTruthy();
    expect(booking).toMatchObject({
      status: "confirmed",
      type: "scheduled",
      source: "marketplace",
      mode: "phone",
      lawyerId,
      isNewClient: true,
      chargedPence: 0,
      feeType: "new_client",
      feePence: 2500,
      applicationFeePence: 0,
      invoiceFeePence: 2500,
      feeStatus: "pending",
      payment: null,
    });
    expect(client).toMatchObject({ status: "confirmed", paidPence: 0, remainingPence: 0 });

    const messages = await t.db.message.findMany({ where: { to: who.email } });
    expect(messages).toHaveLength(1);
    expect(messages[0]!.subject).toContain(booking.reference);
    expect(messages[0]!.body).toContain(`/booking/${checkout.bookingToken}`);
    expect(messages[0]!.body).toContain("paid a fee by the firm");
    expect(await t.db.message.count({ where: { channel: "sms", to: "+447700900100" } })).toBe(1);
    const consents = await t.db.consent.findMany({ where: { email: who.email } });
    expect(consents.map((consent) => consent.documentKey).sort()).toEqual(["privacy", "terms"]);
  });

  it("a paid service is a booking only after the payment, and the slot is held meanwhile", async () => {
    const [slot] = await freeSlots(paidId);
    const who = person();
    const started = await post(
      `/api/public/firms/${slug}/checkouts`,
      order(paidId, slot!.start, who),
    ).expect(201);
    const checkout = started.body as CheckoutDto;
    expect(checkout).toMatchObject({ payPence: 6000, bookingToken: null, standIn: true });
    expect(await t.db.booking.count({ where: { clientEmail: who.email } })).toBe(0);
    // Nobody else is offered the held time.
    expect((await freeSlots(paidId)).map((free) => free.start)).not.toContain(slot!.start);
    await post(`/api/public/firms/${slug}/checkouts`, order(paidId, slot!.start)).expect(409);

    const first = await post(`/api/public/checkouts/${checkout.checkoutId}/confirm`).expect(200);
    const again = await post(`/api/public/checkouts/${checkout.checkoutId}/confirm`).expect(200);
    expect(again.body).toEqual(first.body);
    const bookings = await t.db.booking.findMany({
      where: { clientEmail: who.email },
      include: { payment: true },
    });
    expect(bookings).toHaveLength(1);
    expect(bookings[0]).toMatchObject({
      status: "confirmed",
      chargedPence: 6000,
      feeType: "new_client",
      feePence: 2500,
      applicationFeePence: 2500,
      invoiceFeePence: 0,
    });
    expect(bookings[0]!.payment).toMatchObject({ amountPence: 6000, applicationFeePence: 2500 });
    expect((await freeSlots(paidId)).map((free) => free.start)).not.toContain(slot!.start);
  });

  it("a client who booked this firm before carries no fee, by email or by phone", async () => {
    const who = person();
    expect((await book(paidId, who)).booking.feeType).toBe("new_client");
    const sameEmail = await book(paidId, { ...person(), email: who.email });
    expect(sameEmail.booking).toMatchObject({ isNewClient: false, feeType: "none", feePence: 0 });
    expect(sameEmail.booking.feeStatus).toBe("void");
    const samePhone = await book(freeId, { ...person(), phone: who.phone, mode: "phone" });
    expect(samePhone.booking).toMatchObject({ isNewClient: false, feeType: "none" });
  });

  it("a booking through the firm's own link carries only the processing fee", async () => {
    const paid = await book(paidId, { source: "firm_link" });
    expect(paid.booking).toMatchObject({
      source: "firm_link",
      feeType: "processing",
      feePence: 100,
      applicationFeePence: 100,
    });
    const free = await book(freeId, { source: "firm_link", mode: "video" });
    expect(free.booking).toMatchObject({ source: "firm_link", feeType: "none", feePence: 0 });
  });

  it("a deposit service charges the deposit and shows what is left to pay the firm", async () => {
    const { checkout, booking, client } = await book(depositId, { mode: "in_person" });
    expect(checkout.payPence).toBe(5000);
    expect(booking).toMatchObject({
      pricePence: 18_000,
      chargedPence: 5000,
      feePence: 3600,
      applicationFeePence: 3600,
      officeAddress: "1 High Street, Leeds, LS1 1AA",
    });
    expect(client).toMatchObject({ paidPence: 5000, remainingPence: 13_000 });
    expect(client.mapUrl).toContain("google.com/maps");
  });

  it("an area with the crisis flag needs the 'not for emergencies' tick", async () => {
    const [slot] = await freeSlots(familyId);
    const who = person();
    await post(`/api/public/firms/${slug}/checkouts`, order(familyId, slot!.start, who)).expect(
      400,
    );
    await post(
      `/api/public/firms/${slug}/checkouts`,
      order(familyId, slot!.start, { ...who, crisisAccepted: true }),
    ).expect(201);
  });

  it("refuses what is not on offer", async () => {
    const [slot] = await freeSlots(paidId);
    const url = `/api/public/firms/${slug}/checkouts`;
    // A way the service is not offered, a lawyer who does not deliver it, no terms tick.
    await post(url, order(paidId, slot!.start, { mode: "phone" })).expect(400);
    await post(url, order(paidId, slot!.start, { lawyerId: secondLawyerId })).expect(404);
    await post(url, order(paidId, slot!.start, { acceptTerms: false })).expect(422);
    await post(url, order(paidId, slot!.start, { phone: "12345" })).expect(422);
    // A time outside working hours, and one in the past.
    const night = `${slot!.start.slice(0, 10)}T03:00:00.000Z`;
    await post(url, order(paidId, night)).expect(409);
    await post(url, order(paidId, "2020-01-06T10:00:00.000Z")).expect(409);
    // Another firm's service, and a firm that does not exist.
    await post(`/api/public/firms/${otherSlug}/checkouts`, order(paidId, slot!.start)).expect(404);
    await post("/api/public/firms/no-such-firm/checkouts", order(paidId, slot!.start)).expect(404);
    await post("/api/public/checkouts/0198a1c0-0000-7000-8000-000000000000/confirm").expect(404);
  });

  it("a firm that is not approved cannot be booked", async () => {
    await t.db.firm.update({ where: { id: firm.firmId }, data: { status: "suspended" } });
    const start = new Date(Date.now() + 2 * 86_400_000).toISOString();
    await post(`/api/public/firms/${slug}/checkouts`, order(paidId, start)).expect(404);
    await t.db.firm.update({ where: { id: firm.firmId }, data: { status: "approved" } });
  });
});

describe("no double booking", () => {
  it("'any lawyer' fills each lawyer once, then the time is gone", async () => {
    const both = await freeSlots(depositId);
    // The last day on offer: nothing else in this file is booked that far ahead.
    const slot = both.findLast((free) => free.start.endsWith(":00:00.000Z"))!;
    const url = `/api/public/firms/${slug}/checkouts`;
    const ask = () => post(url, order(depositId, slot.start, { mode: "in_person" }));
    const first = (await ask().expect(201)).body as CheckoutDto;
    const second = (await ask().expect(201)).body as CheckoutDto;
    await ask().expect(409);
    await post(`/api/public/checkouts/${first.checkoutId}/confirm`).expect(200);
    await post(`/api/public/checkouts/${second.checkoutId}/confirm`).expect(200);
    const taken = await t.db.booking.findMany({ where: { startsAt: new Date(slot.start) } });
    expect(taken.map((booking) => booking.lawyerId).sort()).toEqual(
      [lawyerId, secondLawyerId].sort(),
    );
  });

  it("two clients asking for the same slot at the same moment: one gets it", async () => {
    const [slot] = await freeSlots(paidId);
    const url = `/api/public/firms/${slug}/checkouts`;
    const answers = await Promise.all(
      [1, 2, 3, 4].map(() => post(url, order(paidId, slot!.start))),
    );
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409, 409, 409]);
  });

  it("the database itself refuses a second live booking over the same time", async () => {
    const { booking } = await book(paidId);
    const copy = {
      firmId: booking.firmId,
      lawyerId: booking.lawyerId,
      type: "scheduled",
      mode: "video",
      source: "marketplace",
      // Starts halfway through the first one.
      startsAt: new Date(booking.startsAt.getTime() + 15 * 60_000),
      endsAt: new Date(booking.endsAt.getTime() + 15 * 60_000),
      serviceName: "Copy",
      clientName: "Someone Else",
      clientEmail: "else@example.test",
      clientPhone: "+447700900999",
      isNewClient: true,
      priceType: "free",
      pricePence: 0,
      chargedPence: 0,
      feeType: "none",
      feePence: 0,
      applicationFeePence: 0,
      invoiceFeePence: 0,
    } as const;
    await expect(
      t.db.booking.create({
        data: { ...copy, reference: "GAL-TEST0001", tokenHash: "one", status: "confirmed" },
      }),
    ).rejects.toThrow();
    // A cancelled booking holds no time, and another lawyer is free.
    await t.db.booking.create({
      data: { ...copy, reference: "GAL-TEST0002", tokenHash: "two", status: "cancelled" },
    });
    await t.db.booking.create({
      data: {
        ...copy,
        reference: "GAL-TEST0003",
        tokenHash: "three",
        status: "confirmed",
        lawyerId: secondLawyerId,
      },
    });
  });

  it("a payment that arrives after the hold ran out and the slot went is refused", async () => {
    const [slot] = await freeSlots(paidId);
    const url = `/api/public/firms/${slug}/checkouts`;
    const slow = (await post(url, order(paidId, slot!.start)).expect(201)).body as CheckoutDto;
    await t.db.checkout.update({
      where: { id: slow.checkoutId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const quick = (await post(url, order(paidId, slot!.start)).expect(201)).body as CheckoutDto;
    await post(`/api/public/checkouts/${quick.checkoutId}/confirm`).expect(200);

    const late = await post(`/api/public/checkouts/${slow.checkoutId}/confirm`).expect(409);
    expect((late.body as { message: string }).message).toContain("taken");
    expect(await t.db.booking.count({ where: { startsAt: new Date(slot!.start), lawyerId } })).toBe(
      1,
    );
    const checkout = await t.db.checkout.findUniqueOrThrow({ where: { id: slow.checkoutId } });
    expect(checkout).toMatchObject({ status: "abandoned", bookingId: null });
  });

  it("starting again lets go of the slot the client was holding", async () => {
    // Two times that do not overlap.
    const [first, , , , second] = await freeSlots(paidId);
    const who = person();
    const url = `/api/public/firms/${slug}/checkouts`;
    const old = (await post(url, order(paidId, first!.start, who)).expect(201)).body as CheckoutDto;
    await post(url, order(paidId, second!.start, who)).expect(201);
    expect((await freeSlots(paidId)).map((free) => free.start)).toContain(first!.start);
    await post(`/api/public/checkouts/${old.checkoutId}/confirm`).expect(409);
  });
});

describe("the client's booking page", () => {
  it("opens only with the secret from the link, and gives a calendar file", async () => {
    const { token, client, booking } = await book(paidId);
    expect(client).toMatchObject({
      reference: booking.reference,
      serviceName: "First consultation",
      lawyerName: "Pat Person",
      mode: "video",
      paidPence: 6000,
    });
    expect(client.firm.slug).toBe(slug);
    // The link's secret is not stored: only its hash is.
    expect(booking.tokenHash).not.toContain(token);
    await t
      .browser()
      .get(`/api/public/bookings/${token.slice(0, -2)}xx`)
      .expect(404);
    await t
      .browser()
      .get(`/api/public/bookings/${booking.reference}-aaaaaaaaaaaaaaaaaaaa`)
      .expect(404);

    const file = await t.browser().get(`/api/public/bookings/${token}/calendar`).expect(200);
    expect(file.headers["content-type"]).toContain("text/calendar");
    expect(file.text).toContain("BEGIN:VEVENT");
    expect(file.text).toContain(`UID:${booking.reference}@getalawyer`);
    expect(file.text).toContain(
      `DTSTART:${booking.startsAt.toISOString().replaceAll(/[-:]|\.\d{3}/g, "")}`,
    );
  });
});

describe("the firm's bookings", () => {
  const list = async (who: Joined | Firm, query = "") => {
    const browser = "browser" in who ? who.browser : who.owner;
    const response = await browser.get(`/api/portal/bookings${query}`).expect(200);
    return response.body as Page<BookingRowDto>;
  };

  it("the owner sees the whole firm's bookings, a lawyer only their own", async () => {
    const all = await list(firm);
    expect(all.total).toBeGreaterThan(8);
    const mine = await list(secondLawyer);
    expect(mine.total).toBeGreaterThan(0);
    expect(mine.total).toBeLessThan(all.total);
    expect(mine.items.every((row) => row.lawyer.id === secondLawyerId)).toBe(true);
    // The lawyer filter cannot widen what a lawyer sees.
    const tried = await list(secondLawyer, `?lawyerId=${lawyerId}`);
    expect(tried.items.every((row) => row.lawyer.id === secondLawyerId)).toBe(true);
  });

  it("filters by lawyer, source and status", async () => {
    const byLawyer = await list(firm, `?lawyerId=${secondLawyerId}`);
    expect(byLawyer.items.every((row) => row.lawyer.id === secondLawyerId)).toBe(true);
    const byLink = await list(firm, "?source=firm_link");
    expect(byLink.total).toBe(2);
    expect((await list(firm, "?status=cancelled")).total).toBe(1);
    expect((await list(firm, "?from=2020-01-01&to=2020-01-31")).total).toBe(0);
    await firm.owner.get("/api/portal/bookings?status=nonsense").expect(422);
  });

  it("the booking detail shows the client, the money and the timeline", async () => {
    const { booking } = await book(paidId, { summary: "My visa runs out in March." });
    const response = await firm.owner.get(`/api/portal/bookings/${booking.id}`).expect(200);
    const detail = response.body as BookingDetailDto;
    expect(detail).toMatchObject({
      reference: booking.reference,
      clientEmail: booking.clientEmail,
      summary: "My visa runs out in March.",
      isNewClient: true,
      feeType: "new_client",
      feePence: 2500,
      payment: { amountPence: 6000, refundedPence: 0 },
    });
    expect(detail.timeline.map((event) => event.type)).toEqual(["booked"]);
    // The lawyer on the booking may open it; the firm's other lawyer may not.
    await lawyer.browser.get(`/api/portal/bookings/${booking.id}`).expect(200);
    await secondLawyer.browser.get(`/api/portal/bookings/${booking.id}`).expect(404);
  });

  it("another firm never sees the booking", async () => {
    const { booking } = await book(paidId);
    await other.owner.get(`/api/portal/bookings/${booking.id}`).expect(404);
    expect((await list(other)).total).toBe(0);
    const calendar = await other.owner.get("/api/portal/bookings/calendar").expect(200);
    expect(calendar.body).toEqual([]);
    const day = await other.owner.get("/api/portal/my-day").expect(200);
    expect((day.body as MyDayDto).bookings).toEqual([]);
  });

  it("the calendar and My day hold the bookings of their days", async () => {
    const week = await firm.owner.get("/api/portal/bookings/calendar?days=7").expect(200);
    const rows = week.body as BookingRowDto[];
    expect(rows.length).toBeGreaterThan(5);
    expect(rows.every((row) => row.status !== "cancelled")).toBe(true);
    expect([...rows].sort((a, b) => a.startsAt.localeCompare(b.startsAt))).toEqual(rows);

    // A booking today is on the lawyer's My day.
    const { booking } = await book(paidId);
    const soon = new Date(Date.now() + 60_000);
    await t.db.booking.update({
      where: { id: booking.id },
      data: {
        startsAt: soon,
        endsAt: new Date(soon.getTime() + 30 * 60_000),
        lawyerId: secondLawyerId,
      },
    });
    const mine = await secondLawyer.browser.get("/api/portal/my-day").expect(200);
    const day = mine.body as MyDayDto;
    expect(day.bookings.map((row) => row.id)).toContain(booking.id);
    expect(day.bookings.find((row) => row.id === booking.id)!.clientPhone).toMatch(/^\+44/);
    const theirs = await lawyer.browser.get("/api/portal/my-day").expect(200);
    expect((theirs.body as MyDayDto).bookings.map((row) => row.id)).not.toContain(booking.id);
  });

  it("gives the firm its own booking link and widget code", async () => {
    const response = await firm.owner.get("/api/portal/booking-link").expect(200);
    expect(response.body).toEqual({
      url: `${ORIGIN}/f/${slug}/book`,
      widget: `<script src="${ORIGIN}/widget.js" data-firm="${slug}" async></script>`,
    });
    await lawyer.browser.get("/api/portal/booking-link").expect(403);
  });
});
