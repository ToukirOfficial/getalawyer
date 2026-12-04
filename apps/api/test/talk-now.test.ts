import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type {
  CallDto,
  CheckoutDto,
  DirectoryDto,
  IncomingRequestDto,
  LawyerCardDto,
  PresenceDto,
  TalkNowOptionsDto,
} from "@gal/shared";
import { PresenceService } from "../src/directory/presence.service.js";
import { TalkNowService } from "../src/talk-now/talk-now.service.js";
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

let t: TestApp;
let firm: Firm;
let other: Firm;
let lawyer: Joined;
let secondLawyer: Joined;
let otherLawyer: Joined;
let admin: Browser;
let lawyerId: string;
let secondLawyerId: string;
let immigrationId: string;
let familyId: string;
let presence: PresenceService;

const MINUTE = 60_000;
let phoneCounter = 300;
const person = () => ({
  name: "Chris Client",
  email: `${unique("client")}@example.test`,
  phone: `07700 900${phoneCounter++}`,
});
const post = (path: string, body: object = {}) =>
  t.browser().post(path).set("Origin", ORIGIN).send(body);
const send = (browser: Browser, method: "post" | "put" | "delete", path: string, body = {}) =>
  browser[method](path).set("Origin", ORIGIN).send(body);
const ask = (over: object = {}) => ({
  minutes: 30,
  areaId: immigrationId,
  summary: "My visa runs out next month and I need advice.",
  acceptTerms: true,
  ...person(),
  ...over,
});
const row = (id: string) =>
  t.db.booking.findUniqueOrThrow({ where: { id }, include: { payment: true, events: true } });
const tick = () => t.app.get(VideoService).tick();
const call = (token: string) => `/api/public/bookings/${token}/call`;
const room = (id: string) => `/api/portal/bookings/${id}/call`;

/** Holds the card and sends the request to the lawyer. */
const request = async (over: object = {}, to = lawyerId) => {
  const started = await post(`/api/public/lawyers/${to}/talk-now`, ask(over)).expect(201);
  const checkout = started.body as CheckoutDto;
  const confirmed = await post(`/api/public/checkouts/${checkout.checkoutId}/confirm`).expect(200);
  const { token } = confirmed.body as { token: string };
  const made = await t.db.checkout.findUniqueOrThrow({ where: { id: checkout.checkoutId } });
  return { token, id: made.bookingId!, checkout };
};
const accepted = async () => {
  const made = await request();
  await send(lawyer.browser, "post", `/api/portal/talk-now/${made.id}/accept`).expect(204);
  return made;
};

beforeAll(async () => {
  t = await createTestApp();
  presence = t.app.get(PresenceService);
  firm = await signUpFirm(t, "500001");
  other = await signUpFirm(t, "500002");
  admin = await platformUser(t, "admin");
  lawyer = await addMember(t, firm, "lawyer");
  secondLawyer = await addMember(t, firm, "lawyer");
  otherLawyer = await addMember(t, other, "lawyer");
  const profile = (member: Joined) =>
    t.db.lawyerProfile.findFirstOrThrow({ where: { memberId: member.memberId } });
  lawyerId = (await profile(lawyer)).id;
  secondLawyerId = (await profile(secondLawyer)).id;
  immigrationId = (await t.db.areaOfLaw.findFirstOrThrow({ where: { slug: "immigration" } })).id;
  familyId = (await t.db.areaOfLaw.findFirstOrThrow({ where: { slug: "family" } })).id;
  await t.db.lawyerArea.create({ data: { lawyerId, areaId: familyId } });

  for (const one of [firm, other]) {
    await t.db.firm.update({
      where: { id: one.firmId },
      data: { status: "approved", stripeAccountId: `acct_test_${one.firmId}`, payoutsReady: true },
    });
    await t.db.talkNowPrice.createMany({
      data: [
        { firmId: one.firmId, minutes: 15, pricePence: 3000, enabled: true },
        { firmId: one.firmId, minutes: 30, pricePence: 5000, enabled: true },
        { firmId: one.firmId, minutes: 60, pricePence: 9000, enabled: false },
      ],
    });
  }
  await t.db.lawyerProfile.updateMany({ data: { status: "approved" } });
  await t.db.document.updateMany({ data: { status: "approved" } });
});
afterAll(() => t.close());

/** Every test starts with nobody on a call and the first lawyer online. */
beforeEach(async () => {
  await t.db.booking.updateMany({
    where: { status: { in: ["requested", "confirmed", "in_progress"] } },
    data: { status: "cancelled" },
  });
  await t.db.checkout.updateMany({ where: { status: "open" }, data: { status: "abandoned" } });
  for (const id of [lawyerId, secondLawyerId]) await presence.goOffline(id);
  await insurance(true);
  await send(lawyer.browser, "put", "/api/portal/presence", { online: true }).expect(200);
});

/** The firm's insurance document: approved and in date, or gone. */
async function insurance(present: boolean) {
  await t.db.document.deleteMany({ where: { firmId: firm.firmId, type: "insurance" } });
  if (!present) return;
  const certificate = await t.db.document.findFirstOrThrow({ where: { lawyerId } });
  await t.db.document.create({
    data: {
      firmId: firm.firmId,
      type: "insurance",
      fileId: certificate.fileId,
      expiresOn: new Date("2099-01-31"),
      status: "approved",
    },
  });
}

describe("the online switch (PRD 5.3)", () => {
  it("a lawyer whose firm and documents are in order goes online and shows in the directory", async () => {
    const state = (await lawyer.browser.get("/api/portal/presence").expect(200))
      .body as PresenceDto;
    expect(state).toEqual({ status: "online", blockers: [] });
    const found = (await t.browser().get("/api/public/directory?online=1").expect(200))
      .body as DirectoryDto;
    expect(found.onlineLawyers.map((one) => one.id)).toEqual([lawyerId]);

    await send(lawyer.browser, "put", "/api/portal/presence", { online: false }).expect(200);
    const after = (await t.browser().get("/api/public/directory?online=1").expect(200))
      .body as DirectoryDto;
    expect(after.onlineLawyers).toEqual([]);
  });

  it("is refused, with the reason, when something is missing", async () => {
    await send(lawyer.browser, "put", "/api/portal/presence", { online: false }).expect(200);
    await insurance(false);
    const refused = await send(lawyer.browser, "put", "/api/portal/presence", {
      online: true,
    }).expect(409);
    expect((refused.body as { message: string }).message).toContain("insurance");
    await insurance(true);

    await t.db.firm.update({ where: { id: firm.firmId }, data: { payoutsReady: false } });
    const state = (await lawyer.browser.get("/api/portal/presence").expect(200))
      .body as PresenceDto;
    expect(state.status).toBe("offline");
    expect(state.blockers).toHaveLength(1);
    await send(lawyer.browser, "put", "/api/portal/presence", { online: true }).expect(409);
    await t.db.firm.update({ where: { id: firm.firmId }, data: { payoutsReady: true } });

    await t.db.lawyerProfile.update({ where: { id: lawyerId }, data: { status: "suspended" } });
    await send(lawyer.browser, "put", "/api/portal/presence", { online: true }).expect(409);
    await t.db.lawyerProfile.update({ where: { id: lawyerId }, data: { status: "approved" } });
  });

  it("someone who goes online and then loses the right is taken offline", async () => {
    await insurance(false);
    const state = (await lawyer.browser.get("/api/portal/presence").expect(200))
      .body as PresenceDto;
    expect(state.status).toBe("offline");
    expect(await presence.status(lawyerId)).toBe("offline");
  });

  it("only lawyers have a switch", async () => {
    await send(firm.owner, "put", "/api/portal/presence", { online: true }).expect(409);
    await send(admin, "put", "/api/portal/presence", { online: true }).expect(403);
    await send(t.browser(), "put", "/api/portal/presence", { online: true }).expect(401);
    await send(lawyer.browser, "put", "/api/portal/presence", { online: "yes" }).expect(422);
  });

  it("15 minutes with the app closed sets the lawyer offline; a heartbeat keeps them online", async () => {
    await presence.setSeenAt(lawyerId, Date.now() - 14 * MINUTE);
    expect(await presence.status(lawyerId)).toBe("online");
    await presence.setSeenAt(lawyerId, Date.now() - 16 * MINUTE);
    expect(await presence.status(lawyerId)).toBe("offline");
    // The heartbeat of an app that is still open brings the time forward again.
    await send(lawyer.browser, "post", "/api/portal/presence/beat").expect(204);
    expect(await presence.status(lawyerId)).toBe("online");

    await presence.setSeenAt(lawyerId, Date.now() - 16 * MINUTE);
    await t.app.get(TalkNowService).sweep();
    await send(lawyer.browser, "post", "/api/portal/presence/beat").expect(204);
    expect(await presence.status(lawyerId)).toBe("offline");
  });
});

describe("what a client can choose (C-10)", () => {
  it("shows the switched-on blocks of an online lawyer and nothing for one who is offline", async () => {
    const options = (await t.browser().get(`/api/public/lawyers/${lawyerId}/talk-now`).expect(200))
      .body as TalkNowOptionsDto;
    expect(options.available).toBe(true);
    expect(options.blocks).toEqual([
      { minutes: 15, pricePence: 3000 },
      { minutes: 30, pricePence: 5000 },
    ]);
    expect(options.areas.map((area) => [area.name, area.crisis])).toEqual(
      expect.arrayContaining([
        ["Immigration", false],
        ["Family", true],
      ]),
    );

    const off = (
      await t.browser().get(`/api/public/lawyers/${secondLawyerId}/talk-now`).expect(200)
    ).body as TalkNowOptionsDto;
    expect(off).toMatchObject({ available: false, blocks: [] });
    expect(off.reason).toContain("not online");
    await post(`/api/public/lawyers/${secondLawyerId}/talk-now`, ask()).expect(409);
  });

  it("leaves out a block that would run into the lawyer's next appointment", async () => {
    const soon = new Date(Date.now() + 25 * MINUTE);
    const appointment = await t.db.booking.create({
      data: {
        reference: unique("GAL"),
        firmId: firm.firmId,
        lawyerId,
        type: "scheduled",
        mode: "phone",
        status: "confirmed",
        source: "firm_link",
        startsAt: soon,
        endsAt: new Date(soon.getTime() + 30 * MINUTE),
        serviceName: "Phone appointment",
        clientName: "Ann Other",
        clientEmail: "ann@example.test",
        clientPhone: "+447700900999",
        tokenHash: unique("hash"),
        isNewClient: false,
        priceType: "free",
        pricePence: 0,
        chargedPence: 0,
        feeType: "none",
        feePence: 0,
        applicationFeePence: 0,
        invoiceFeePence: 0,
      },
    });
    const options = (await t.browser().get(`/api/public/lawyers/${lawyerId}/talk-now`).expect(200))
      .body as TalkNowOptionsDto;
    expect(options.blocks.map((block) => block.minutes)).toEqual([15]);
    await post(`/api/public/lawyers/${lawyerId}/talk-now`, ask({ minutes: 30 })).expect(409);
    await t.db.booking.delete({ where: { id: appointment.id } });
  });

  it("checks the form: block, area, summary, terms and the crisis tick (C-11)", async () => {
    const path = `/api/public/lawyers/${lawyerId}/talk-now`;
    await post(path, ask({ minutes: 60 })).expect(400);
    await post(path, ask({ minutes: 20 })).expect(422);
    await post(path, ask({ summary: "Help" })).expect(422);
    await post(path, ask({ acceptTerms: false })).expect(422);
    // The second lawyer does not cover family law.
    await send(secondLawyer.browser, "put", "/api/portal/presence", { online: true }).expect(200);
    await post(`/api/public/lawyers/${secondLawyerId}/talk-now`, ask({ areaId: familyId })).expect(
      400,
    );
    await post(path, ask({ areaId: familyId })).expect(400);
    await post(path, ask({ website: "http://spam.example" })).expect(400);
    expect(await t.db.checkout.count({ where: { status: "open" } })).toBe(0);

    const started = await post(path, ask({ areaId: familyId, crisisAccepted: true })).expect(201);
    const checkout = started.body as CheckoutDto;
    expect(checkout).toMatchObject({ payPence: 5000, bookingToken: null, standIn: true });
    await post(`/api/public/checkouts/${checkout.checkoutId}/confirm`).expect(200);
    const made = await t.db.booking.findFirstOrThrow({ where: { status: "requested" } });
    expect(made.serviceName).toBe("Talk now: Family, 30 minutes");
    expect(
      await t.db.consent.count({
        where: { email: made.clientEmail, documentKey: "crisis_notice" },
      }),
    ).toBe(1);
  });

  it("keeps the lawyer for the first client while they pay", async () => {
    const path = `/api/public/lawyers/${lawyerId}/talk-now`;
    await post(path, ask()).expect(201);
    const second = await post(path, ask()).expect(409);
    expect((second.body as { message: string }).message).toContain("not been charged");
  });
});

describe("the request (PRD 5.4)", () => {
  it("reaches only that lawyer, who becomes busy; the card is held, not charged", async () => {
    const { token, id } = await request();
    const made = await row(id);
    expect(made).toMatchObject({
      type: "instant",
      mode: "video",
      status: "requested",
      blockMinutes: 30,
      pricePence: 5000,
      feeType: "new_client",
      feeStatus: "pending",
      payment: null,
    });
    expect(made.acceptBy!.getTime() - made.createdAt.getTime()).toBeLessThanOrEqual(61_000);
    expect(await presence.status(lawyerId)).toBe("busy");
    // Busy: not in the directory, and no second request.
    expect(
      ((await t.browser().get("/api/public/talk-now/online").expect(200)).body as LawyerCardDto[])
        .length,
    ).toBe(0);
    await post(`/api/public/lawyers/${lawyerId}/talk-now`, ask()).expect(409);
    await send(lawyer.browser, "put", "/api/portal/presence", { online: false }).expect(409);

    const incoming = (await lawyer.browser.get("/api/portal/talk-now/incoming").expect(200))
      .body as {
      request: IncomingRequestDto | null;
    };
    expect(incoming.request).toMatchObject({
      id,
      clientName: "Chris Client",
      minutes: 30,
      pricePence: 5000,
      isNewClient: true,
    });
    for (const browser of [secondLawyer.browser, firm.owner, otherLawyer.browser]) {
      const nothing = (await browser.get("/api/portal/talk-now/incoming").expect(200)).body as {
        request: null;
      };
      expect(nothing.request).toBeNull();
    }

    const waiting = (await t.browser().get(call(token)).expect(200)).body as CallDto;
    expect(waiting).toMatchObject({ status: "requested", type: "instant", minutes: 30 });
    expect(waiting.acceptBy).not.toBeNull();
    // Nobody can enter a room before the lawyer accepts.
    await post(`${call(token)}/join`).expect(409);
  });

  it("only the lawyer who was asked can accept or decline", async () => {
    const { id } = await request();
    for (const action of ["accept", "decline"]) {
      const path = `/api/portal/talk-now/${id}/${action}`;
      await send(t.browser(), "post", path).expect(401);
      await send(admin, "post", path).expect(403);
      await send(secondLawyer.browser, "post", path).expect(404);
      await send(firm.owner, "post", path).expect(404);
      await send(otherLawyer.browser, "post", path).expect(404);
    }
    expect((await row(id)).status).toBe("requested");
  });

  it("declined: no charge, nothing owed, the lawyer is free and the client sees who else is online", async () => {
    const { token, id } = await request();
    await send(lawyer.browser, "post", `/api/portal/talk-now/${id}/decline`).expect(204);
    const after = await row(id);
    expect(after).toMatchObject({ status: "declined", feeStatus: "void", payment: null });
    expect(after.events.map((event) => event.type)).toEqual(["requested", "declined"]);
    expect(await presence.status(lawyerId)).toBe("online");
    expect(((await t.browser().get(call(token)).expect(200)).body as CallDto).status).toBe(
      "declined",
    );
    const others = (await t.browser().get("/api/public/talk-now/online").expect(200))
      .body as LawyerCardDto[];
    expect(others.map((one) => one.id)).toEqual([lawyerId]);
    await send(lawyer.browser, "post", `/api/portal/talk-now/${id}/accept`).expect(409);
    await send(lawyer.browser, "post", `/api/portal/talk-now/${id}/decline`).expect(409);
    // Declined does not make them a returning client.
    const again = await request({ email: after.clientEmail });
    expect((await row(again.id)).isNewClient).toBe(true);
  });

  it("no answer in 60 seconds: expired, no charge, and a late accept is refused", async () => {
    const { token, id } = await request();
    await t.app.get(TalkNowService).expire(id);
    expect((await row(id)).status).toBe("requested");

    await t.db.booking.update({ where: { id }, data: { acceptBy: new Date(Date.now() - 1000) } });
    expect(
      (
        (await lawyer.browser.get("/api/portal/talk-now/incoming").expect(200)).body as {
          request: null;
        }
      ).request,
    ).toBeNull();
    await send(lawyer.browser, "post", `/api/portal/talk-now/${id}/accept`).expect(409);
    const after = await row(id);
    expect(after).toMatchObject({ status: "expired", feeStatus: "void", payment: null });
    expect(await presence.status(lawyerId)).toBe("online");
    expect(((await t.browser().get(call(token)).expect(200)).body as CallDto).status).toBe(
      "expired",
    );
  });

  it("the client's own page ends an unanswered request, and so does the sweep", async () => {
    const first = await request();
    await t.db.booking.update({
      where: { id: first.id },
      data: { acceptBy: new Date(Date.now() - 1000) },
    });
    expect(((await t.browser().get(call(first.token)).expect(200)).body as CallDto).status).toBe(
      "expired",
    );

    const second = await request();
    await t.db.booking.update({
      where: { id: second.id },
      data: { acceptBy: new Date(Date.now() - 1000) },
    });
    await t.app.get(TalkNowService).sweep();
    expect((await row(second.id)).status).toBe("expired");
  });

  it("a lawyer who went offline while the client paid: no request and no charge", async () => {
    const started = await post(`/api/public/lawyers/${lawyerId}/talk-now`, ask()).expect(201);
    const { checkoutId } = started.body as CheckoutDto;
    await send(lawyer.browser, "put", "/api/portal/presence", { online: false }).expect(200);
    const refused = await post(`/api/public/checkouts/${checkoutId}/confirm`).expect(409);
    expect((refused.body as { message: string }).message).toContain("not been charged");
    expect((await t.db.checkout.findUniqueOrThrow({ where: { id: checkoutId } })).status).toBe(
      "abandoned",
    );
    expect(await t.db.booking.count({ where: { status: "requested" } })).toBe(0);
  });

  it("a client who leaves the payment screen lets go of the lawyer after 10 minutes", async () => {
    const started = await post(`/api/public/lawyers/${lawyerId}/talk-now`, ask()).expect(201);
    const { checkoutId } = started.body as CheckoutDto;
    await t.db.checkout.update({
      where: { id: checkoutId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await post(`/api/public/lawyers/${lawyerId}/talk-now`, ask()).expect(201);
    await post(`/api/public/checkouts/${checkoutId}/confirm`).expect(409);
  });
});

describe("the call (PRD 5.4.4 to 5.4.6)", () => {
  it("accepted: both have 3 minutes to join and the firm cannot cancel or mark it", async () => {
    const { token, id } = await accepted();
    const made = await row(id);
    expect(made.status).toBe("confirmed");
    const left = made.joinBy!.getTime() - Date.now();
    expect(left).toBeGreaterThan(2.9 * MINUTE);
    expect(left).toBeLessThanOrEqual(3 * MINUTE);
    expect(await presence.status(lawyerId)).toBe("busy");
    expect(
      await t.db.message.count({
        where: { to: made.clientEmail, subject: { contains: "join the call" } },
      }),
    ).toBe(1);

    const state = (await t.browser().get(call(token)).expect(200)).body as CallDto;
    expect(state).toMatchObject({ status: "confirmed", phase: "open", type: "instant" });
    expect(state.noShowAt).toBe(made.joinBy!.toISOString());

    await send(firm.owner, "post", `/api/portal/bookings/${id}/cancel`, {
      reason: "Changed my mind.",
    }).expect(409);
    await send(firm.owner, "post", `/api/portal/bookings/${id}/outcome`, {
      outcome: "attended",
    }).expect(409);
    await post(`/api/public/bookings/${token}/cancel`).expect(409);
    await send(lawyer.browser, "post", `/api/portal/talk-now/${id}/accept`).expect(409);
  });

  it("both joined: the card is charged, the clock starts, and it completes at the end", async () => {
    const { token, id } = await accepted();
    await post(`${call(token)}/join`).expect(200);
    expect((await row(id)).payment).toBeNull();
    await send(lawyer.browser, "post", `${room(id)}/join`).expect(200);

    const running = await row(id);
    expect(running.status).toBe("in_progress");
    expect(running.payment).toMatchObject({ amountPence: 5000, refundedPence: 0 });
    expect(running.payment!.applicationFeePence).toBe(running.applicationFeePence);
    expect(running.endsAt.getTime() - running.startsAt.getTime()).toBe(30 * MINUTE);
    expect(Date.now() - running.startsAt.getTime()).toBeLessThan(5000);
    expect(running.events.map((event) => event.type)).toEqual(
      expect.arrayContaining(["requested", "accepted", "joined", "call_started", "paid"]),
    );

    // The joining time passing changes nothing once the call runs.
    await t.db.booking.update({ where: { id }, data: { joinBy: new Date(Date.now() - 1000) } });
    await tick();
    expect((await row(id)).status).toBe("in_progress");
    expect(await presence.status(lawyerId)).toBe("busy");

    await t.db.booking.update({
      where: { id },
      data: {
        startsAt: new Date(Date.now() - 31 * MINUTE),
        endsAt: new Date(Date.now() - 1000),
      },
    });
    await tick();
    await tick();
    const done = await row(id);
    expect(done).toMatchObject({ status: "completed", feeStatus: "earned" });
    expect(done.payment!.refundedPence).toBe(0);
    expect(done.events.filter((event) => event.type === "paid")).toHaveLength(1);
    expect(await presence.status(lawyerId)).toBe("online");
    await post(`${call(token)}/join`).expect(409);
  });

  it("the lawyer did not join in 3 minutes: no charge and nothing owed", async () => {
    const { token, id } = await accepted();
    await post(`${call(token)}/join`).expect(200);
    await tick();
    expect((await row(id)).status).toBe("confirmed");

    await t.db.booking.update({ where: { id }, data: { joinBy: new Date(Date.now() - 1000) } });
    await tick();
    await tick();
    const after = await row(id);
    expect(after).toMatchObject({ status: "no_show_firm", feeStatus: "void", payment: null });
    expect(await presence.status(lawyerId)).toBe("online");
    expect(
      await t.db.message.count({
        where: { to: after.clientEmail, subject: { contains: "no charge" } },
      }),
    ).toBe(1);
    expect(((await t.browser().get(call(token)).expect(200)).body as CallDto).phase).toBe("over");
  });

  it("the client did not join in 3 minutes: also no charge (PRD 5.7)", async () => {
    const { id } = await accepted();
    await send(lawyer.browser, "post", `${room(id)}/join`).expect(200);
    await t.db.booking.update({ where: { id }, data: { joinBy: new Date(Date.now() - 1000) } });
    await tick();
    const after = await row(id);
    expect(after).toMatchObject({ status: "no_show_client", feeStatus: "void", payment: null });
    expect(await presence.status(lawyerId)).toBe("online");
  });

  it("nobody joined: the firm's no-show", async () => {
    const { id } = await accepted();
    await t.db.booking.update({ where: { id }, data: { joinBy: new Date(Date.now() - 1000) } });
    await tick();
    expect((await row(id)).status).toBe("no_show_firm");
  });
});

describe("push alerts on a device (S-16)", () => {
  const device = (host: string) => ({
    endpoint: `https://${host}/send/${unique("device")}`,
    keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) },
  });

  it("saves a device from a real push service and nothing else", async () => {
    const path = "/api/portal/push/subscriptions";
    await send(t.browser(), "post", path, device("fcm.googleapis.com")).expect(401);
    await send(admin, "post", path, device("fcm.googleapis.com")).expect(403);
    // The server would be sending to these: an inside address or someone's own server.
    await send(lawyer.browser, "post", path, device("127.0.0.1")).expect(400);
    await send(lawyer.browser, "post", path, device("evil.example")).expect(400);
    await send(lawyer.browser, "post", path, device("fcm.googleapis.com.evil.example")).expect(400);
    await send(lawyer.browser, "post", path, {
      ...device("fcm.googleapis.com"),
      endpoint: "http://fcm.googleapis.com/send/1",
    }).expect(422);

    const mine = device("fcm.googleapis.com");
    await send(lawyer.browser, "post", path, mine).expect(204);
    await send(lawyer.browser, "post", path, mine).expect(204);
    await send(lawyer.browser, "post", path, device("updates.push.services.mozilla.com")).expect(
      204,
    );
    expect(await t.db.pushSubscription.count()).toBe(2);

    // Another person cannot remove my device.
    await send(secondLawyer.browser, "delete", path, { endpoint: mine.endpoint }).expect(204);
    expect(await t.db.pushSubscription.count()).toBe(2);
    await send(lawyer.browser, "delete", path, { endpoint: mine.endpoint }).expect(204);
    expect(await t.db.pushSubscription.count()).toBe(1);
  });
});
