import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  BookingDetailDto,
  CallDto,
  CheckoutDto,
  ClientBookingDto,
  SlotDto,
} from "@gal/shared";
import { VideoService } from "../src/video/video.service.js";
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

/** Base64, as Daily's webhook secrets are. */
const WEBHOOK_SECRET = Buffer.from("a-test-secret-for-daily-webhooks").toString("base64");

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
/** £60 paid video call with the first lawyer. */
let paidId: string;
/** Free 15-minute call with the first lawyer. */
let freeId: string;

let phoneCounter = 700;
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

beforeAll(async () => {
  t = await createTestApp({ dailyWebhookSecret: WEBHOOK_SECRET });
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
let moves = 0;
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

const MINUTE = 60_000;
const call = (token: string) => `/api/public/bookings/${token}/call`;
const room = (id: string) => `/api/portal/bookings/${id}/call`;
/** Pretends the call starts `minutes` from now (negative = it has started) and lasts 30. */
const startsInMinutes = async (id: string, minutes: number) => {
  const startsAt = new Date(Date.now() + minutes * MINUTE - ++moves * 1000);
  await t.db.booking.update({
    where: { id },
    data: { startsAt, endsAt: new Date(startsAt.getTime() + 30 * MINUTE) },
  });
};
const tick = () => t.app.get(VideoService).tick();
/** A video booking whose start is `minutes` away. One at a time is live, so they never overlap. */
const videoCall = async (minutes: number, serviceId = paidId) => {
  await t.db.booking.updateMany({
    where: { status: { in: ["confirmed", "in_progress"] } },
    data: { status: "cancelled" },
  });
  const made = await bookFar(serviceId);
  await startsInMinutes(made.booking.id, minutes);
  return made;
};

describe("the room opens 10 minutes before and closes at the end time", () => {
  it("too early: the page says when it opens and nobody can join", async () => {
    const { token, booking } = await videoCall(30);
    const state = (await t.browser().get(call(token)).expect(200)).body as CallDto;
    expect(state).toMatchObject({
      role: "client",
      phase: "early",
      youJoined: false,
      otherJoined: false,
      standIn: true,
    });
    expect(new Date(state.startsAt).getTime() - new Date(state.opensAt).getTime()).toBe(
      10 * MINUTE,
    );
    await post(`${call(token)}/join`).expect(409);
    await send(lawyer.browser, "post", `${room(booking.id)}/join`).expect(409);
    expect((await row(booking.reference)).clientJoinedAt).toBeNull();
  });

  it("the booking page tells a video client when the room opens, and nobody else", async () => {
    const video = await videoCall(30);
    expect(video.client.callOpensAt).not.toBeNull();
    await post(`/api/public/bookings/${video.token}/cancel`).expect(200);
    const after = await t.browser().get(`/api/public/bookings/${video.token}`).expect(200);
    expect((after.body as ClientBookingDto).callOpensAt).toBeNull();
  });

  it("after the end time, and for a phone or cancelled booking, there is nothing to join", async () => {
    const over = await videoCall(-31);
    expect(((await t.browser().get(call(over.token)).expect(200)).body as CallDto).phase).toBe(
      "over",
    );
    await post(`${call(over.token)}/join`).expect(409);

    const cancelled = await videoCall(5);
    await post(`/api/public/bookings/${cancelled.token}/cancel`).expect(200);
    await post(`${call(cancelled.token)}/join`).expect(409);

    const phone = await videoCall(5, freeId);
    await t.db.booking.update({ where: { id: phone.booking.id }, data: { mode: "phone" } });
    await post(`${call(phone.token)}/join`).expect(409);
    expect(((await t.browser().get(call(phone.token)).expect(200)).body as CallDto).phase).toBe(
      "over",
    );
  });
});

describe("who can enter the room", () => {
  it("the client with the link and the booking's own lawyer, nobody else", async () => {
    const { token, booking } = await videoCall(5);
    for (const path of ["", "/join", "/leave"]) {
      const method = path ? "post" : "get";
      const ask = (browser: Browser) =>
        method === "get"
          ? browser.get(room(booking.id))
          : send(browser, "post", `${room(booking.id)}${path}`);
      await ask(t.browser()).expect(401);
      await ask(admin).expect(403);
      await ask(support).expect(403);
      // Another lawyer of the same firm, the owner (not a lawyer) and another firm: not found.
      await ask(secondLawyer.browser).expect(404);
      await ask(firm.owner).expect(404);
      await ask(other.owner).expect(404);
    }
    await t.browser().get(call("not-a-real-token-not-a-real-token-123456789")).expect(404);
    await post(`${call("not-a-real-token-not-a-real-token-123456789")}/join`).expect(404);
    expect((await row(booking.reference)).lawyerJoinedAt).toBeNull();

    const state = (await lawyer.browser.get(room(booking.id)).expect(200)).body as CallDto;
    expect(state).toMatchObject({ role: "lawyer", phase: "open", otherName: "Chris Client" });
    await post(`${call(token)}/join`).expect(200);
  });
});

describe("the call itself (PRD 5.5.5)", () => {
  it("is in progress once both have joined, and completed with the fee earned at the end time", async () => {
    const { token, booking } = await videoCall(-1);
    await post(`${call(token)}/join`).expect(200);
    let state = (await t.browser().get(call(token)).expect(200)).body as CallDto;
    expect(state).toMatchObject({ status: "confirmed", youJoined: true, otherJoined: false });

    await send(lawyer.browser, "post", `${room(booking.id)}/join`).expect(200);
    state = (await t.browser().get(call(token)).expect(200)).body as CallDto;
    expect(state).toMatchObject({ status: "in_progress", youJoined: true, otherJoined: true });

    // Leaving and coming back changes nothing: the timer never pauses.
    await post(`${call(token)}/leave`).expect(204);
    await post(`${call(token)}/join`).expect(200);
    await tick();
    expect((await row(booking.reference)).status).toBe("in_progress");

    // The firm cannot mark or cancel a call that is running.
    await send(firm.owner, "post", `/api/portal/bookings/${booking.id}/outcome`, {
      outcome: "client_no_show",
    }).expect(409);
    await send(firm.owner, "post", `/api/portal/bookings/${booking.id}/cancel`, {
      reason: "Changed my mind.",
    }).expect(409);

    await startsInMinutes(booking.id, -31);
    await tick();
    await tick();
    const after = await row(booking.reference);
    expect(after).toMatchObject({ status: "completed", feeStatus: "earned" });
    expect(after.payment!.refundedPence).toBe(0);
    const types = after.events.map((event) => event.type);
    expect(types.filter((type) => type === "joined")).toHaveLength(3);
    expect(types).toEqual(expect.arrayContaining(["call_started", "left", "completed"]));
    expect(types.filter((type) => type === "completed")).toHaveLength(1);
    await post(`${call(token)}/join`).expect(409);

    const detail = (await firm.owner.get(`/api/portal/bookings/${booking.id}`).expect(200))
      .body as BookingDetailDto;
    expect(detail.clientJoinedAt).not.toBeNull();
    expect(detail.lawyerJoinedAt).not.toBeNull();
  });

  it("the firm never marks the outcome of a video call", async () => {
    const { booking } = await videoCall(-1);
    const detail = (await firm.owner.get(`/api/portal/bookings/${booking.id}`).expect(200))
      .body as BookingDetailDto;
    expect(detail.canMarkOutcome).toBe(false);
    await send(firm.owner, "post", `/api/portal/bookings/${booking.id}/outcome`, {
      outcome: "client_no_show",
    }).expect(409);
    expect((await row(booking.reference)).status).toBe("confirmed");
  });
});

describe("no-shows on video (PRD 5.7)", () => {
  it("nothing is decided before 10 minutes have passed", async () => {
    const { token, booking } = await videoCall(-9);
    await post(`${call(token)}/join`).expect(200);
    await tick();
    expect((await row(booking.reference)).status).toBe("confirmed");
  });

  it("the lawyer did not join: the client is refunded in full and the firm owes nothing", async () => {
    const { token, booking } = await videoCall(-9);
    await post(`${call(token)}/join`).expect(200);
    await startsInMinutes(booking.id, -11);
    await tick();
    await tick();
    const after = await row(booking.reference);
    expect(after).toMatchObject({ status: "no_show_firm", feeStatus: "void", cancelledBy: null });
    expect(after.payment).toMatchObject({
      refundedPence: 6000,
      feeReversedPence: booking.applicationFeePence,
      status: "refunded",
    });
    expect(after.refunds).toHaveLength(1);
    expect(
      await t.db.message.count({
        where: { to: booking.clientEmail, subject: { contains: "did not join" } },
      }),
    ).toBe(1);
    // A later booking by the same person still counts as a new client (open question 1).
    await post(`${call(token)}/join`).expect(409);
  });

  it("nobody joined: also the firm's no-show, so the client is not charged", async () => {
    const { booking } = await videoCall(-11);
    await tick();
    const after = await row(booking.reference);
    expect(after.status).toBe("no_show_firm");
    expect(after.payment!.refundedPence).toBe(6000);
  });

  it("the client did not join a paid call: no refund and the fee is earned", async () => {
    const { booking } = await videoCall(-9);
    await send(lawyer.browser, "post", `${room(booking.id)}/join`).expect(200);
    await startsInMinutes(booking.id, -11);
    await tick();
    const after = await row(booking.reference);
    expect(after).toMatchObject({ status: "no_show_client", feeStatus: "earned" });
    expect(after.payment!.refundedPence).toBe(0);
  });

  it("the client did not join a free call: nothing is owed", async () => {
    const { booking } = await videoCall(-9, freeId);
    await send(lawyer.browser, "post", `${room(booking.id)}/join`).expect(200);
    await startsInMinutes(booking.id, -11);
    await tick();
    expect(await row(booking.reference)).toMatchObject({
      status: "no_show_client",
      feeStatus: "void",
      payment: null,
    });
  });

  it("the admin's waiting time is the one used", async () => {
    await t.db.setting.upsert({
      where: { key: "noShowMinutes" },
      create: { key: "noShowMinutes", value: 20 },
      update: { value: 20 },
    });
    const { booking } = await videoCall(-15);
    await tick();
    expect((await row(booking.reference)).status).toBe("confirmed");
    await t.db.setting.update({ where: { key: "noShowMinutes" }, data: { value: 10 } });
    await tick();
    expect((await row(booking.reference)).status).toBe("no_show_firm");
  });
});

describe("the video service's webhook", () => {
  const sign = (body: string, timestamp: string, secret = WEBHOOK_SECRET) =>
    createHmac("sha256", Buffer.from(secret, "base64"))
      .update(`${timestamp}.${body}`)
      .digest("base64");
  const deliver = (body: string, signature?: string, timestamp = "1765360800") => {
    const request = t
      .browser()
      .post("/api/webhooks/daily")
      .set("Content-Type", "application/json")
      .set("X-Webhook-Timestamp", timestamp);
    return (signature === undefined ? request : request.set("X-Webhook-Signature", signature)).send(
      body,
    );
  };
  const joinedEvent = (roomName: string, who: string, id = unique("evt")) =>
    JSON.stringify({
      version: "1.0.0",
      type: "participant.joined",
      id,
      payload: { room: roomName, user_id: who, session_id: unique("s"), joined_at: 1765360800.5 },
      event_ts: 1765360801,
    });

  it("refuses anything without a good signature", async () => {
    const { booking } = await videoCall(-1);
    await t.db.booking.update({ where: { id: booking.id }, data: { roomName: "gal-room-a" } });
    const body = joinedEvent("gal-room-a", "lawyer");
    await deliver(body).expect(400);
    await deliver(body, "bm90LXRoZS1zaWduYXR1cmU=").expect(400);
    await deliver(
      body,
      sign(body, "1765360800", Buffer.from("another-secret").toString("base64")),
    ).expect(400);
    // A good signature for another body or another timestamp is no good either.
    await deliver(body, sign(joinedEvent("gal-room-a", "client"), "1765360800")).expect(400);
    await deliver(body, sign(body, "1765360799")).expect(400);
    expect((await row(booking.reference)).lawyerJoinedAt).toBeNull();
  });

  it("answers Daily's test call, records joins once, and starts the call when both are in", async () => {
    const test = JSON.stringify({ test: "test" });
    await deliver(test, sign(test, "1765360800")).expect(200);

    const { booking } = await videoCall(-1);
    await t.db.booking.update({ where: { id: booking.id }, data: { roomName: "gal-room-b" } });
    const first = joinedEvent("gal-room-b", "client", "evt-client-1");
    await deliver(first, sign(first, "1765360800")).expect(200);
    await deliver(first, sign(first, "1765360800")).expect(200);
    let after = await row(booking.reference);
    expect(after.status).toBe("confirmed");
    expect(after.clientJoinedAt?.toISOString()).toBe("2025-12-10T10:00:00.500Z");
    expect(after.events.filter((event) => event.type === "joined")).toHaveLength(1);

    // Someone with no token id, an unknown room and another event type are ignored.
    for (const body of [
      joinedEvent("gal-room-b", "somebody-else"),
      joinedEvent("gal-no-such-room", "lawyer"),
      JSON.stringify({
        type: "meeting.started",
        id: unique("evt"),
        payload: { room: "gal-room-b" },
      }),
    ]) {
      await deliver(body, sign(body, "1765360800")).expect(200);
    }
    expect((await row(booking.reference)).lawyerJoinedAt).toBeNull();

    const second = joinedEvent("gal-room-b", "lawyer");
    await deliver(second, sign(second, "1765360800")).expect(200);
    after = await row(booking.reference);
    expect(after.status).toBe("in_progress");
    expect(after.events.map((event) => event.type)).toContain("call_started");
  });
});
