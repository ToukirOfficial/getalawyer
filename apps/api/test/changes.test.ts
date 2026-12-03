import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AdminBookingDetailDto,
  BookingDetailDto,
  CheckoutDto,
  ClientBookingDto,
  DisputeDetailDto,
  DisputeRowDto,
  Page,
  SlotDto,
} from "@gal/shared";
import { ChangesService } from "../src/bookings/changes.service.js";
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

let t: TestApp;
let firm: Firm;
let other: Firm;
let lawyer: Joined;
let secondLawyer: Joined;
let admin: Browser;
let support: Browser;
let lawyerId: string;
let secondLawyerId: string;
let slug: string;
/** £60 paid call (phone unless a test asks for video) with the first lawyer. */
let paidId: string;
/** Free 15-minute phone call with the first lawyer. */
let freeId: string;
/** £180 with a £50 deposit, in person, either lawyer. */
let depositId: string;

let phoneCounter = 500;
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
  mode: "phone",
  start,
  acceptTerms: true,
  ...person(),
  ...over,
});

beforeAll(async () => {
  t = await createTestApp();
  firm = await signUpFirm(t, "500001");
  other = await signUpFirm(t, "500002");
  admin = await platformUser(t, "admin");
  support = await platformUser(t, "support");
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
  paidId = await service({
    name: "First consultation",
    priceType: "paid",
    pricePence: 6000,
    modes: ["video", "phone"],
  });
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
});
afterAll(() => t.close());

const HOUR = 3_600_000;
const send = (browser: Browser, method: "post" | "patch", path: string, body: object = {}) =>
  browser[method](path).set("Origin", ORIGIN).send(body);
const row = (reference: string) =>
  t.db.booking.findUniqueOrThrow({
    where: { reference },
    include: { payment: true, refunds: true, events: true },
  });
/**
 * Pretends the appointment is `hours` away (negative = it has started). Each call lands two
 * minutes earlier than the last and lasts one minute, so two live bookings never overlap.
 */
let moves = 0;
const startsIn = async (id: string, hours: number) => {
  const startsAt = new Date(Date.now() + hours * HOUR - ++moves * 120_000);
  await t.db.booking.update({
    where: { id },
    data: { startsAt, endsAt: new Date(startsAt.getTime() + 60_000) },
  });
};
const emailsTo = (to: string, subject: string) =>
  t.db.message.count({ where: { to, channel: "email", subject: { contains: subject } } });
/** A far slot, so tests never fight over the next free one. */
const bookFar = async (serviceId: string, over: object = {}) => {
  const slots = await freeSlots(serviceId);
  const slot = slots.findLast((one) => new Date(one.start).getTime() > Date.now() + 49 * HOUR)!;
  const started = await post(
    `/api/public/firms/${slug}/checkouts`,
    order(serviceId, slot.start, over),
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
  const booking = await row(client.reference);
  return { token: token!, client, booking };
};

describe("the client cancels (PRD 5.6)", () => {
  it("before the cut-off: full refund, our fee given back, no fee owed", async () => {
    const { token, client, booking } = await bookFar(paidId);
    expect(client).toMatchObject({ canCancel: true, canReschedule: true, cancelRefundPence: 6000 });

    const response = await post(`/api/public/bookings/${token}/cancel`).expect(200);
    expect(response.body).toMatchObject({
      status: "cancelled",
      cancelledBy: "client",
      refundedPence: 6000,
      canCancel: false,
    });
    const after = await row(client.reference);
    expect(after.feeStatus).toBe("void");
    expect(after.payment).toMatchObject({
      refundedPence: 6000,
      feeReversedPence: booking.applicationFeePence,
      status: "refunded",
    });
    expect(after.refunds).toHaveLength(1);
    expect(after.refunds[0]).toMatchObject({ amountPence: 6000, byUserId: null });
    expect(await emailsTo(booking.clientEmail, "is cancelled")).toBe(1);

    // A second try changes nothing and refunds nothing more.
    await post(`/api/public/bookings/${token}/cancel`).expect(409);
    expect((await row(client.reference)).payment!.refundedPence).toBe(6000);
  });

  it("after the cut-off: no refund, the firm keeps the money and gets our fee back", async () => {
    const { token, client, booking } = await bookFar(paidId);
    await startsIn(booking.id, 3);
    const page = await t.browser().get(`/api/public/bookings/${token}`).expect(200);
    expect(page.body).toMatchObject({
      canCancel: true,
      canReschedule: false,
      cancelRefundPence: 0,
    });

    await post(`/api/public/bookings/${token}/cancel`).expect(200);
    const after = await row(client.reference);
    expect(after.status).toBe("cancelled");
    expect(after.feeStatus).toBe("void");
    expect(after.payment).toMatchObject({
      refundedPence: 0,
      feeReversedPence: booking.applicationFeePence,
      status: "succeeded",
    });
    expect(after.refunds).toHaveLength(0);
  });

  it("the firm's own cut-off at the time of booking is the one that counts", async () => {
    await t.db.firm.update({ where: { id: firm.firmId }, data: { cutoffHours: 2 } });
    const { token, client, booking } = await bookFar(paidId);
    // The firm tightens its rule afterwards: this booking keeps the 2 hours it was sold with.
    await t.db.firm.update({ where: { id: firm.firmId }, data: { cutoffHours: 24 } });
    expect(booking.cutoffHours).toBe(2);
    await startsIn(booking.id, 3);
    await post(`/api/public/bookings/${token}/cancel`).expect(200);
    expect((await row(client.reference)).payment!.refundedPence).toBe(6000);
  });

  it("a free booking cancels with nothing to refund, and one that has started cannot be cancelled", async () => {
    const free = await bookFar(freeId, { mode: "phone" });
    await post(`/api/public/bookings/${free.token}/cancel`).expect(200);
    const after = await row(free.client.reference);
    expect(after).toMatchObject({ status: "cancelled", feeStatus: "void", payment: null });

    const started = await bookFar(freeId, { mode: "phone" });
    await startsIn(started.booking.id, -0.1);
    await post(`/api/public/bookings/${started.token}/cancel`).expect(409);
    await post("/api/public/bookings/not-a-real-token-not-a-real-token-123456789/cancel").expect(
      404,
    );
  });
});

describe("the client moves the appointment", () => {
  it("the new booking takes the payment, the source and the fee; the old one is cancelled", async () => {
    const { token, client, booking } = await bookFar(paidId);
    const slots = (await t.browser().get(`/api/public/bookings/${token}/slots?days=7`).expect(200))
      .body as SlotDto[];
    expect(slots.some((slot) => slot.start === client.startsAt)).toBe(false);
    const target = slots.find(
      (slot) =>
        new Date(slot.start).getTime() > Date.now() + 30 * HOUR && slot.start !== client.startsAt,
    )!;

    const moved = await post(`/api/public/bookings/${token}/reschedule`, {
      start: target.start,
    }).expect(200);
    const newToken = (moved.body as { token: string }).token;
    expect(newToken).not.toBe(token);

    const old = await row(client.reference);
    expect(old).toMatchObject({ status: "cancelled", feeStatus: "void", payment: null });
    const oldPage = await t.browser().get(`/api/public/bookings/${token}`).expect(200);
    expect(oldPage.body).toMatchObject({ status: "cancelled", movedToToken: newToken });

    const page = (await t.browser().get(`/api/public/bookings/${newToken}`).expect(200))
      .body as ClientBookingDto;
    expect(page).toMatchObject({ status: "confirmed", startsAt: target.start, refundedPence: 0 });
    const next = await row(page.reference);
    expect(next).toMatchObject({
      rescheduledFromId: booking.id,
      source: booking.source,
      isNewClient: booking.isNewClient,
      feeType: booking.feeType,
      feePence: booking.feePence,
      applicationFeePence: booking.applicationFeePence,
      feeStatus: "pending",
      chargedPence: 6000,
    });
    // One payment, never refunded, now on the new booking.
    expect(next.payment).toMatchObject({ id: booking.payment!.id, refundedPence: 0 });
    expect(await t.db.payment.count({ where: { id: booking.payment!.id } })).toBe(1);
    expect(await emailsTo(booking.clientEmail, "has moved")).toBe(1);
  });

  it("refuses a time that is taken, and any move after the cut-off", async () => {
    const first = await bookFar(paidId);
    const second = await bookFar(paidId);
    await post(`/api/public/bookings/${second.token}/reschedule`, {
      start: first.client.startsAt,
    }).expect(409);
    await post(`/api/public/bookings/${second.token}/reschedule`, {
      start: second.client.startsAt,
    }).expect(409);
    expect((await row(second.client.reference)).status).toBe("confirmed");

    await startsIn(second.booking.id, 3);
    await t.browser().get(`/api/public/bookings/${second.token}/slots`).expect(409);
    const slots = await freeSlots(paidId);
    await post(`/api/public/bookings/${second.token}/reschedule`, {
      start: slots.at(-1)!.start,
    }).expect(409);
  });
});

describe("the firm cancels and marks the outcome (P-26)", () => {
  it("the firm cancelling refunds in full even an hour before, and tells the client", async () => {
    const { client, booking } = await bookFar(depositId, { mode: "in_person" });
    await startsIn(booking.id, 1);
    await send(firm.owner, "post", `/api/portal/bookings/${booking.id}/cancel`, {}).expect(422);
    const response = await send(firm.owner, "post", `/api/portal/bookings/${booking.id}/cancel`, {
      reason: "The lawyer is unwell today.",
    }).expect(200);
    expect(response.body as BookingDetailDto).toMatchObject({
      status: "cancelled",
      cancelledBy: "firm",
      feeStatus: "void",
      payment: { amountPence: 5000, refundedPence: 5000 },
      canCancel: false,
    });
    expect((await row(client.reference)).refunds[0]).toMatchObject({ amountPence: 5000 });
    expect(await emailsTo(booking.clientEmail, "is cancelled")).toBe(1);
    await send(firm.owner, "post", `/api/portal/bookings/${booking.id}/cancel`, {
      reason: "Trying again.",
    }).expect(409);
  });

  it("a lawyer can act on their own bookings only, and another firm on none", async () => {
    const { booking } = await bookFar(paidId);
    const cancel = (browser: Browser) =>
      send(browser, "post", `/api/portal/bookings/${booking.id}/cancel`, {
        reason: "Not available that day.",
      });
    const outcome = (browser: Browser) =>
      send(browser, "post", `/api/portal/bookings/${booking.id}/outcome`, { outcome: "attended" });
    await cancel(secondLawyer.browser).expect(404);
    await outcome(secondLawyer.browser).expect(404);
    await cancel(other.owner).expect(404);
    await outcome(other.owner).expect(404);
    await cancel(admin).expect(403);
    await cancel(t.browser()).expect(401);
    expect((await row(booking.reference)).status).toBe("confirmed");
    await cancel(lawyer.browser).expect(200);
  });

  it("attended: completed and the fee is earned; not before the start; only once", async () => {
    const { booking } = await bookFar(paidId);
    const mark = (outcome: string) =>
      send(lawyer.browser, "post", `/api/portal/bookings/${booking.id}/outcome`, { outcome });
    await mark("attended").expect(409);
    await startsIn(booking.id, -1);
    await mark("something_else").expect(422);
    const response = await mark("attended").expect(200);
    expect(response.body).toMatchObject({ status: "completed", feeStatus: "earned" });
    await mark("client_no_show").expect(409);
    await send(firm.owner, "post", `/api/portal/bookings/${booking.id}/cancel`, {
      reason: "Too late for this.",
    }).expect(409);
    expect((await row(booking.reference)).payment!.refundedPence).toBe(0);
  });

  it("client did not come: the firm keeps a paid booking's money and the fee is earned; a free one owes nothing", async () => {
    const paid = await bookFar(paidId);
    await startsIn(paid.booking.id, -1);
    const response = await send(
      firm.owner,
      "post",
      `/api/portal/bookings/${paid.booking.id}/outcome`,
      { outcome: "client_no_show" },
    ).expect(200);
    expect(response.body).toMatchObject({ status: "no_show_client", feeStatus: "earned" });
    expect((await row(paid.booking.reference)).payment!.refundedPence).toBe(0);

    const free = await bookFar(freeId, { mode: "phone" });
    await startsIn(free.booking.id, -1);
    const second = await send(
      firm.owner,
      "post",
      `/api/portal/bookings/${free.booking.id}/outcome`,
      { outcome: "client_no_show" },
    ).expect(200);
    expect(second.body).toMatchObject({ status: "no_show_client", feeStatus: "void" });
  });
});

describe("reminders and the 48-hour rule (S-10)", () => {
  it("sends each reminder once, and none to someone who has only just booked", async () => {
    const changes = t.app.get(ChangesService);
    const early = await bookFar(paidId);
    const late = await bookFar(paidId);
    // One was booked three days ago; the other a minute ago. Both are 23 hours away.
    await t.db.booking.update({
      where: { id: early.booking.id },
      data: { createdAt: new Date(Date.now() - 72 * HOUR) },
    });
    await startsIn(early.booking.id, 23);
    await startsIn(late.booking.id, 22);

    await changes.sendReminders();
    await changes.sendReminders();
    expect(await emailsTo(early.booking.clientEmail, "is tomorrow")).toBe(1);
    expect(await emailsTo(late.booking.clientEmail, "is tomorrow")).toBe(0);
    expect(
      await t.db.message.count({
        where: { to: early.booking.clientPhone, channel: "sms", body: { contains: "reminder" } },
      }),
    ).toBe(1);

    await startsIn(early.booking.id, 0.9);
    await changes.sendReminders();
    await changes.sendReminders();
    expect(await emailsTo(early.booking.clientEmail, "is in one hour")).toBe(1);

    // A cancelled booking gets no reminder.
    const cancelled = await bookFar(freeId, { mode: "phone" });
    await t.db.booking.update({
      where: { id: cancelled.booking.id },
      data: { createdAt: new Date(Date.now() - 72 * HOUR) },
    });
    await post(`/api/public/bookings/${cancelled.token}/cancel`).expect(200);
    await startsIn(cancelled.booking.id, 23);
    await changes.sendReminders();
    expect(await emailsTo(cancelled.booking.clientEmail, "is tomorrow")).toBe(0);
  });

  it("an appointment the firm never marked counts as attended after 48 hours, not before", async () => {
    const changes = t.app.get(ChangesService);
    const recent = await bookFar(paidId);
    const old = await bookFar(paidId);
    await startsIn(recent.booking.id, -47);
    await startsIn(old.booking.id, -49);
    await changes.markOverdueAttended();
    expect((await row(recent.booking.reference)).status).toBe("confirmed");
    const after = await row(old.booking.reference);
    expect(after).toMatchObject({ status: "completed", feeStatus: "earned" });
    expect(after.events.some((event) => event.note?.includes("automatically"))).toBe(true);
  });
});

describe("reviews (C-25)", () => {
  it("only after a completed appointment, once, 1 to 5 stars", async () => {
    const { token, booking } = await bookFar(paidId);
    const review = (body: object) => post(`/api/public/bookings/${token}/review`, body);
    await review({ rating: 5 }).expect(409);
    await startsIn(booking.id, -1);
    await send(firm.owner, "post", `/api/portal/bookings/${booking.id}/outcome`, {
      outcome: "attended",
    }).expect(200);
    const page = await t.browser().get(`/api/public/bookings/${token}`).expect(200);
    expect(page.body).toMatchObject({ canReview: true, review: null });
    await review({ rating: 6 }).expect(422);
    await review({ rating: 0 }).expect(422);
    const done = await review({ rating: 4, comment: "Clear and kind." }).expect(200);
    expect(done.body).toMatchObject({
      canReview: false,
      review: { rating: 4, comment: "Clear and kind." },
    });
    await review({ rating: 1 }).expect(409);
    expect(await t.db.review.count({ where: { bookingId: booking.id } })).toBe(1);
  });
});

describe("disputes and admin refunds (C-24, A-06 to A-08)", () => {
  let token: string;
  let bookingId: string;
  let reference: string;
  let disputeId: string;

  beforeAll(async () => {
    const made = await bookFar(paidId);
    token = made.token;
    bookingId = made.booking.id;
    reference = made.booking.reference;
    await startsIn(bookingId, -2);
    await send(firm.owner, "post", `/api/portal/bookings/${bookingId}/outcome`, {
      outcome: "attended",
    }).expect(200);
  });

  it("the client's report becomes a dispute; a second report waits for the first", async () => {
    await post(`/api/public/bookings/${token}/report`, { message: "short" }).expect(422);
    const response = await post(`/api/public/bookings/${token}/report`, {
      message: "The lawyer joined twenty minutes late and the call was cut short.",
    }).expect(200);
    expect(response.body).toMatchObject({ reported: true });
    await post(`/api/public/bookings/${token}/report`, {
      message: "Sending the same thing again to be sure.",
    }).expect(409);

    const list = (await support.get("/api/admin/disputes?status=open").expect(200))
      .body as Page<DisputeRowDto>;
    const mine = list.items.find((item) => item.booking.reference === reference)!;
    expect(mine).toMatchObject({ status: "open", openedBy: "client", acknowledgedAt: null });
    expect(new Date(mine.acknowledgeBy).getTime() - new Date(mine.createdAt).getTime()).toBe(
      24 * HOUR,
    );
    disputeId = mine.id;
    // The firm sees that the platform team has it, but not the client's words.
    const firmView = (await firm.owner.get(`/api/portal/bookings/${bookingId}`).expect(200))
      .body as BookingDetailDto;
    expect(firmView.disputeOpen).toBe(true);
    expect(JSON.stringify(firmView)).not.toContain("twenty minutes late");
  });

  it("support works the dispute: a note answers it, resolving needs a reason", async () => {
    const noted = await send(support, "post", `/api/admin/disputes/${disputeId}/notes`, {
      body: "Called the client, asked the firm for its side.",
    }).expect(201);
    const detail = noted.body as DisputeDetailDto;
    expect(detail.acknowledgedAt).not.toBeNull();
    expect(detail.notes).toHaveLength(1);

    await send(support, "patch", `/api/admin/disputes/${disputeId}`, { status: "waiting" }).expect(
      200,
    );
    await send(support, "patch", `/api/admin/disputes/${disputeId}`, {
      status: "resolved",
    }).expect(422);
    const resolved = await send(support, "patch", `/api/admin/disputes/${disputeId}`, {
      status: "resolved",
      resolution: "Half refunded, agreed with both sides.",
    }).expect(200);
    expect(resolved.body).toMatchObject({ status: "resolved" });
    expect((resolved.body as DisputeDetailDto).resolvedAt).not.toBeNull();
    expect(
      await t.db.auditLog.count({ where: { action: "dispute.status", entityId: disputeId } }),
    ).toBe(2);
  });

  it("nobody but platform staff reaches bookings and disputes", async () => {
    for (const browser of [firm.owner, lawyer.browser, t.browser()]) {
      const code = browser === firm.owner || browser === lawyer.browser ? 403 : 401;
      await browser.get("/api/admin/bookings").expect(code);
      await browser.get(`/api/admin/bookings/${bookingId}`).expect(code);
      await browser.get("/api/admin/disputes").expect(code);
      await browser.get(`/api/admin/disputes/${disputeId}`).expect(code);
      await send(browser, "post", `/api/admin/disputes/${disputeId}/notes`, {
        body: "Let me in.",
      }).expect(code);
      await send(browser, "post", `/api/admin/bookings/${bookingId}/refund`, {
        reason: "Give it back.",
      }).expect(code);
    }
    const list = await support.get(`/api/admin/bookings?q=${reference}`).expect(200);
    expect((list.body as Page<unknown>).total).toBe(1);
  });

  it("only a platform admin refunds: part first, fee back in the same share, then the rest", async () => {
    const refund = (browser: Browser, body: object) =>
      send(browser, "post", `/api/admin/bookings/${bookingId}/refund`, body);
    await refund(support, { reason: "Support cannot do this." }).expect(403);
    await refund(admin, { amountPence: 3000 }).expect(422);
    await refund(admin, { amountPence: 6001, reason: "More than was paid." }).expect(409);

    const before = await row(reference);
    const fee = before.applicationFeePence;
    const half = await refund(admin, {
      amountPence: 3000,
      reason: "Call cut short, half agreed.",
    }).expect(200);
    expect(half.body as AdminBookingDetailDto).toMatchObject({
      status: "refunded",
      feeStatus: "earned",
      refundablePence: 3000,
      payment: { refundedPence: 3000, feeReversedPence: Math.floor(fee / 2) },
    });

    const rest = await refund(admin, { reason: "Firm agreed to return it all." }).expect(200);
    expect(rest.body as AdminBookingDetailDto).toMatchObject({
      status: "refunded",
      feeStatus: "void",
      refundablePence: 0,
      payment: { refundedPence: 6000, feeReversedPence: fee },
    });
    await refund(admin, { reason: "Once more for luck." }).expect(409);

    const after = await row(reference);
    expect(after.refunds).toHaveLength(2);
    expect(after.refunds.every((one) => one.byUserId !== null)).toBe(true);
    expect(
      await t.db.auditLog.count({ where: { action: "booking.refund", entityId: bookingId } }),
    ).toBe(2);
  });

  it("an appointment still to come is not refunded by hand, and one cancelled late can be", async () => {
    const live = await bookFar(paidId);
    await send(admin, "post", `/api/admin/bookings/${live.booking.id}/refund`, {
      reason: "Client asked nicely.",
    }).expect(409);

    await startsIn(live.booking.id, 3);
    await post(`/api/public/bookings/${live.token}/cancel`).expect(200);
    const goodwill = await send(admin, "post", `/api/admin/bookings/${live.booking.id}/refund`, {
      reason: "Goodwill: the client was in hospital.",
    }).expect(200);
    expect(goodwill.body).toMatchObject({
      status: "cancelled",
      feeStatus: "void",
      payment: { refundedPence: 6000 },
    });
  });

  it("the team can open a dispute itself, one at a time per booking", async () => {
    const opened = await send(support, "post", "/api/admin/disputes", {
      bookingId,
      message: "The firm phoned to contest the refund.",
    }).expect(201);
    expect(opened.body).toMatchObject({ status: "open", openedBy: "admin" });
    expect((opened.body as DisputeDetailDto).acknowledgedAt).not.toBeNull();
    await send(support, "post", "/api/admin/disputes", {
      bookingId,
      message: "And another one for the same booking.",
    }).expect(409);
  });
});
