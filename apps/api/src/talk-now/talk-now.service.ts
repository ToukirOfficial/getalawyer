import { randomInt } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
} from "@nestjs/common";
import {
  type BookingTokenDto,
  type CheckoutDto,
  type IncomingRequestDto,
  type LawyerCardDto,
  type PresenceDto,
  TALK_NOW_ACCEPT_SECONDS,
  TALK_NOW_JOIN_MINUTES,
  type TalkNowInput,
  type TalkNowMinutes,
  type TalkNowOptionsDto,
} from "@gal/shared";
import { hashToken, linkToken } from "../bookings/booking-link.js";
import { pounds, SIGN_OFF } from "../bookings/text.js";
import type { FirmUser } from "../common/decorators.js";
import { APP_CONFIG, type AppConfig } from "../config.js";
import {
  lawyerSelect,
  marketFirm,
  listedLawyer,
  toLawyerCard,
} from "../directory/directory.service.js";
import { PresenceService } from "../directory/presence.service.js";
import { startOfToday } from "../firms/onboarding.service.js";
import type { Booking, Prisma } from "../generated/prisma/client.js";
import { LegalService } from "../legal/legal.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { PushService } from "../push/push.service.js";
import { QueueService } from "../queue/queue.service.js";
import { RealtimeService } from "../realtime/realtime.service.js";
import {
  type BookingMove,
  LIVE_STATUSES,
  nextStatus,
  NOT_A_CLIENT_STATUSES,
} from "../rules/booking-status.js";
import { decideFee } from "../rules/fees.js";
import { onlineBlockers, RESERVE_MINUTES } from "../rules/talk-now.js";
import { SettingsService } from "../settings/settings.service.js";
import { StripeService } from "../stripe/stripe.service.js";

const MINUTE = 60_000;
/** How long the lawyer is kept for a client who is typing their card details. */
const HOLD_MINUTES = 10;
const REFERENCE_LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const NO_CHARGE = "Your card has not been charged.";

const optionsSelect = {
  ...lawyerSelect,
  member: { select: { userId: true, user: { select: { name: true } } } },
  firm: {
    select: {
      id: true,
      slug: true,
      name: true,
      accountType: true,
      stripeAccountId: true,
      payoutsReady: true,
      talkNowPrices: { where: { enabled: true }, orderBy: { minutes: "asc" } },
    },
  },
  areas: {
    where: { area: { blocked: false } },
    select: { area: { select: { id: true, name: true, crisis: true } } },
    orderBy: { area: { sortOrder: "asc" } },
  },
} satisfies Prisma.LawyerProfileSelect;

/**
 * Talk now (PRD 5.4): a client asks an online lawyer for a call that starts straight away.
 * The card is only held. The lawyer has 60 seconds to accept and both have 3 minutes to join;
 * the money is taken when both are in the room and never otherwise.
 */
@Injectable()
export class TalkNowService implements OnModuleInit {
  private readonly logger = new Logger("TalkNow");

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(PresenceService) private readonly presence: PresenceService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(LegalService) private readonly legal: LegalService,
    @Inject(StripeService) private readonly stripe: StripeService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(QueueService) private readonly queue: QueueService,
    @Inject(RealtimeService) private readonly realtime: RealtimeService,
    @Inject(PushService) private readonly push: PushService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    this.queue.register("talknow.expire", async (data) => {
      await this.expire((data as { bookingId: string }).bookingId);
    });
    this.queue.register("talknow.sweep", async () => {
      await this.sweep();
    });
    this.queue.every("talknow.sweep", 1);
  }

  private token(reference: string): string {
    return linkToken(this.config.jwtSecret, reference);
  }

  // ── The lawyer's online switch (P-19) ─────────────────────────────────────────────────────

  private async blockers(user: FirmUser): Promise<string[]> {
    if (!user.lawyerId) return ["Only lawyers can go online."];
    const inDate = { status: "approved", expiresOn: { gt: startOfToday() } } as const;
    const lawyer = await this.db.lawyerProfile.findFirstOrThrow({
      where: { id: user.lawyerId, firmId: user.firmId },
      select: {
        status: true,
        documents: { where: { ...inDate, type: "practising_certificate" }, select: { id: true } },
        firm: {
          select: {
            status: true,
            payoutsReady: true,
            stripeAccountId: true,
            documents: {
              where: { ...inDate, type: "insurance", lawyerId: null },
              select: { id: true },
            },
            talkNowPrices: { where: { enabled: true }, select: { id: true } },
          },
        },
      },
    });
    return onlineBlockers({
      firmApproved: lawyer.firm.status === "approved",
      lawyerApproved: lawyer.status === "approved",
      payoutsReady: Boolean(lawyer.firm.payoutsReady && lawyer.firm.stripeAccountId),
      insuranceInDate: lawyer.firm.documents.length > 0,
      certificateInDate: lawyer.documents.length > 0,
      hasPrice: lawyer.firm.talkNowPrices.length > 0,
    });
  }

  async presenceOf(user: FirmUser): Promise<PresenceDto> {
    const blockers = await this.blockers(user);
    const status = user.lawyerId ? await this.presence.status(user.lawyerId) : "offline";
    // Something changed since the lawyer went online (a document ran out, say): off they go.
    if (user.lawyerId && blockers.length > 0 && status === "online") {
      await this.presence.goOffline(user.lawyerId);
      return { status: "offline", blockers };
    }
    return { status, blockers };
  }

  async setPresence(user: FirmUser, online: boolean): Promise<PresenceDto> {
    const blockers = await this.blockers(user);
    if (!user.lawyerId) throw new ConflictException(blockers[0]);
    if (online) {
      if (blockers.length > 0) throw new ConflictException(blockers[0]);
      await this.presence.goOnline(user.lawyerId);
    } else {
      if ((await this.presence.status(user.lawyerId)) === "busy") {
        throw new ConflictException("Finish the request or call you have first.");
      }
      await this.presence.goOffline(user.lawyerId);
    }
    return { status: await this.presence.status(user.lawyerId), blockers };
  }

  async beat(user: FirmUser): Promise<void> {
    if (user.lawyerId) await this.presence.beat(user.lawyerId);
  }

  // ── Client: who, how long, pay (C-10, C-14) ───────────────────────────────────────────────

  /** How long the lawyer is free from now, in minutes: until their next booking or held slot. */
  private async freeMinutes(
    db: Prisma.TransactionClient,
    lawyerId: string,
    now: Date,
  ): Promise<number> {
    const [booking, held] = await Promise.all([
      db.booking.findFirst({
        where: { lawyerId, status: { in: [...LIVE_STATUSES] }, endsAt: { gt: now } },
        orderBy: { startsAt: "asc" },
        select: { startsAt: true },
      }),
      db.checkout.findFirst({
        where: { lawyerId, status: "open", expiresAt: { gt: now }, endsAt: { gt: now } },
        orderBy: { startsAt: "asc" },
        select: { startsAt: true },
      }),
    ]);
    const next = [booking, held]
      .filter((one) => one !== null)
      .map((one) => one.startsAt.getTime())
      .sort((a, b) => a - b)[0];
    return next === undefined ? Infinity : Math.floor((next - now.getTime()) / MINUTE);
  }

  private async lawyer(lawyerId: string) {
    const lawyer = await this.db.lawyerProfile.findFirst({
      where: { ...listedLawyer, id: lawyerId, firm: marketFirm },
      select: optionsSelect,
    });
    if (!lawyer) throw new NotFoundException("Lawyer not found");
    return lawyer;
  }

  async options(lawyerId: string): Promise<TalkNowOptionsDto> {
    const lawyer = await this.lawyer(lawyerId);
    const now = new Date();
    const [status, free] = await Promise.all([
      this.presence.status(lawyerId),
      this.freeMinutes(this.db, lawyerId, now),
    ]);
    const name = lawyer.member.user.name;
    const blocks = lawyer.firm.talkNowPrices
      .filter((price) => price.minutes + RESERVE_MINUTES <= free)
      .map((price) => ({
        minutes: price.minutes as TalkNowMinutes,
        pricePence: price.pricePence,
      }));
    const reason =
      status === "busy"
        ? `${name} is on another call right now.`
        : status === "offline"
          ? `${name} is not online right now.`
          : !(lawyer.firm.payoutsReady && lawyer.firm.stripeAccountId)
            ? "This firm cannot take payments at the moment."
            : blocks.length === 0
              ? `${name} has an appointment soon, so there is no time for a call right now.`
              : null;
    return {
      lawyer: toLawyerCard(lawyer, new Set(status === "online" ? [lawyer.id] : [])),
      available: reason === null,
      reason,
      blocks: reason === null ? blocks : [],
      areas: lawyer.areas.map((link) => link.area),
    };
  }

  /** C-15: who else can talk now, for someone whose request was declined or ran out. */
  async online(): Promise<LawyerCardDto[]> {
    const online = await this.presence.onlineLawyerIds();
    if (online.size === 0) return [];
    const lawyers = await this.db.lawyerProfile.findMany({
      where: {
        ...listedLawyer,
        id: { in: [...online] },
        firm: { ...marketFirm, payoutsReady: true, talkNowPrices: { some: { enabled: true } } },
      },
      select: lawyerSelect,
      take: 6,
    });
    return lawyers.map((lawyer) => toLawyerCard(lawyer, online));
  }

  /** Keeps the lawyer for this client and starts the card hold. Nothing is charged. */
  async start(lawyerId: string, input: TalkNowInput, ip: string): Promise<CheckoutDto> {
    const lawyer = await this.lawyer(lawyerId);
    const { firm } = lawyer;
    const name = lawyer.member.user.name;
    const price = firm.talkNowPrices.find((one) => one.minutes === input.minutes);
    if (!price) throw new BadRequestException("That call length is not offered.");
    const area = lawyer.areas.find((link) => link.area.id === input.areaId)?.area;
    if (!area) throw new BadRequestException(`${name} does not cover that area of law.`);
    if (area.crisis && !input.crisisAccepted) {
      throw new BadRequestException("Please confirm that this is not an emergency.");
    }
    if (!(firm.stripeAccountId && firm.payoutsReady)) {
      throw new ConflictException("This firm cannot take payments at the moment.");
    }
    const [settings, termsVersion, privacyVersion] = await Promise.all([
      this.settings.get(),
      this.legal.currentVersion("terms"),
      this.legal.currentVersion("privacy"),
    ]);
    const now = new Date();

    // Someone who starts again lets go of the lawyer they were holding.
    await this.abandon({ type: "instant", clientEmail: input.email, ip, status: "open" });

    const checkout = await this.db.$transaction(async (tx) => {
      // One client at a time per lawyer.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lawyerId}))::text AS locked`;
      if ((await this.presence.status(lawyerId)) !== "online") {
        throw new ConflictException(`${name} is no longer free. ${NO_CHARGE}`);
      }
      if ((await this.freeMinutes(tx, lawyerId, now)) < input.minutes + RESERVE_MINUTES) {
        throw new ConflictException(
          `Someone else is just starting a call with ${name}. ${NO_CHARGE}`,
        );
      }
      // PRD 5.8.2: the same email or phone at this firm before.
      const earlier = await tx.booking.count({
        where: {
          firmId: firm.id,
          status: { notIn: [...NOT_A_CLIENT_STATUSES] },
          OR: [{ clientEmail: input.email }, { clientPhone: input.phone }],
        },
      });
      const isNewClient = earlier === 0;
      const fee = decideFee({
        source: "marketplace",
        isNewClient,
        priceType: "paid",
        pricePence: price.pricePence,
        chargedPence: price.pricePence,
        feePercent: settings.feePercent,
        feeMinimumPence: settings.feeMinimumPence,
        processingFeePence: settings.processingFeePence,
      });
      return tx.checkout.create({
        data: {
          firmId: firm.id,
          lawyerId,
          type: "instant",
          blockMinutes: input.minutes,
          serviceName: `Talk now: ${area.name}, ${input.minutes} minutes`,
          mode: "video",
          startsAt: now,
          endsAt: new Date(now.getTime() + (input.minutes + RESERVE_MINUTES) * MINUTE),
          source: "marketplace",
          expiresAt: new Date(now.getTime() + HOLD_MINUTES * MINUTE),
          clientName: input.name,
          clientEmail: input.email,
          clientPhone: input.phone,
          summary: input.summary,
          isNewClient,
          priceType: "paid",
          pricePence: price.pricePence,
          chargedPence: price.pricePence,
          feeType: fee.feeType,
          feePence: fee.feePence,
          applicationFeePence: fee.applicationFeePence,
          invoiceFeePence: fee.invoicePence,
          termsVersion,
          privacyVersion,
          crisisAccepted: area.crisis,
          ip,
        },
      });
    });

    try {
      const payment = await this.stripe.createPayment({
        accountId: firm.stripeAccountId,
        amountPence: checkout.chargedPence,
        applicationFeePence: checkout.applicationFeePence,
        description: `${checkout.serviceName}, ${firm.name}`,
        receiptEmail: input.email,
        metadata: { checkoutId: checkout.id, firmId: firm.id },
        hold: true,
      });
      await this.db.checkout.update({
        where: { id: checkout.id },
        data: { stripePaymentIntentId: payment.id },
      });
      return {
        checkoutId: checkout.id,
        bookingToken: null,
        payPence: checkout.chargedPence,
        clientSecret: payment.clientSecret,
        publishableKey: this.config.stripePublishableKey,
        standIn: this.stripe.standIn,
        expiresAt: checkout.expiresAt.toISOString(),
      };
    } catch (error) {
      this.logger.error(`Could not start a card hold: ${(error as Error).message}`);
      await this.abandon({ id: checkout.id });
      throw new ConflictException("The card check could not be started. Please try again.");
    }
  }

  /** Lets go of lawyers held by unfinished checkouts, and of any card hold made for them. */
  private async abandon(where: Prisma.CheckoutWhereInput): Promise<void> {
    const held = await this.db.checkout.findMany({
      where: { ...where, type: "instant", status: "open" },
      select: { id: true, stripePaymentIntentId: true },
    });
    if (held.length === 0) return;
    await this.db.checkout.updateMany({
      where: { id: { in: held.map((checkout) => checkout.id) } },
      data: { status: "abandoned" },
    });
    for (const checkout of held) {
      if (!checkout.stripePaymentIntentId) continue;
      await this.stripe
        .cancelPayment(checkout.stripePaymentIntentId)
        .catch((error: unknown) =>
          this.logger.error(
            `Checkout ${checkout.id}: the card hold was not released: ${(error as Error).message}`,
          ),
        );
    }
  }

  /**
   * The browser says the card hold is in place: Stripe is asked, then the request goes to the
   * lawyer, who becomes busy. Null = this checkout is not a talk-now one.
   */
  async request(checkoutId: string): Promise<BookingTokenDto | null> {
    const checkout = await this.db.checkout.findUnique({ where: { id: checkoutId } });
    if (checkout?.type !== "instant") return null;
    if (checkout.status === "completed" && checkout.bookingId) {
      const made = await this.db.booking.findUniqueOrThrow({
        where: { id: checkout.bookingId },
        select: { reference: true },
      });
      return { token: this.token(made.reference) };
    }
    const now = new Date();
    if (checkout.status !== "open" || checkout.expiresAt <= now) {
      await this.abandon({ id: checkout.id });
      throw new ConflictException(`This request ran out. ${NO_CHARGE} Please start again.`);
    }
    const held = checkout.stripePaymentIntentId
      ? await this.stripe.heldPence(checkout.stripePaymentIntentId)
      : 0;
    if (held < checkout.chargedPence) {
      throw new ConflictException("The card check has not gone through yet.");
    }

    const minutes = checkout.blockMinutes ?? 15;
    const reference = `GAL-${Array.from({ length: 8 }, () => REFERENCE_LETTERS[randomInt(REFERENCE_LETTERS.length)]).join("")}`;
    let claimed = false;
    let booking: Booking | null;
    try {
      booking = await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${checkout.lawyerId}))::text AS locked`;
        const mine = await tx.checkout.updateMany({
          where: { id: checkout.id, status: "open" },
          data: { status: "completed" },
        });
        if (mine.count === 0) return null;
        const listed = await tx.lawyerProfile.count({
          where: { ...listedLawyer, id: checkout.lawyerId, firm: marketFirm },
        });
        claimed = listed > 0 && (await this.presence.claim(checkout.lawyerId));
        if (!claimed) throw new ConflictException("gone");
        const made = await tx.booking.create({
          data: {
            reference,
            firmId: checkout.firmId,
            lawyerId: checkout.lawyerId,
            type: "instant",
            mode: "video",
            status: "requested",
            source: "marketplace",
            startsAt: now,
            endsAt: new Date(now.getTime() + (minutes + RESERVE_MINUTES) * MINUTE),
            blockMinutes: minutes,
            acceptBy: new Date(now.getTime() + TALK_NOW_ACCEPT_SECONDS * 1000),
            serviceName: checkout.serviceName ?? `Talk now, ${minutes} minutes`,
            clientName: checkout.clientName,
            clientEmail: checkout.clientEmail,
            clientPhone: checkout.clientPhone,
            summary: checkout.summary,
            tokenHash: hashToken(this.token(reference)),
            isNewClient: checkout.isNewClient,
            priceType: "paid",
            pricePence: checkout.pricePence,
            chargedPence: checkout.chargedPence,
            feeType: checkout.feeType,
            feePence: checkout.feePence,
            applicationFeePence: checkout.applicationFeePence,
            invoiceFeePence: checkout.invoiceFeePence,
            feeStatus: checkout.feeType === "none" ? "void" : "pending",
            // Talk now cannot be cancelled or moved: it starts at once.
            cutoffHours: 0,
          },
        });
        await tx.checkout.update({ where: { id: checkout.id }, data: { bookingId: made.id } });
        await tx.bookingEvent.create({
          data: {
            bookingId: made.id,
            firmId: made.firmId,
            type: "requested",
            note: `Asked to talk now. ${pounds(checkout.chargedPence)} held on the card, not charged`,
          },
        });
        const consent = { firmId: made.firmId, email: made.clientEmail, ip: checkout.ip };
        await tx.consent.createMany({
          data: [
            { ...consent, documentKey: "terms", version: checkout.termsVersion },
            { ...consent, documentKey: "privacy", version: checkout.privacyVersion },
            ...(checkout.crisisAccepted
              ? [{ ...consent, documentKey: "crisis_notice", version: "1" }]
              : []),
          ],
        });
        return made;
      });
    } catch (error) {
      // The lawyer went offline, was taken, or got an appointment in the meantime.
      if (claimed) await this.presence.release(checkout.lawyerId);
      await this.abandon({ id: checkout.id });
      if (!(error instanceof ConflictException)) {
        this.logger.error(`Checkout ${checkout.id}: ${(error as Error).message}`);
      }
      throw new ConflictException(`The lawyer has just become unavailable. ${NO_CHARGE}`);
    }
    if (!booking) return this.request(checkoutId);

    const lawyer = await this.db.lawyerProfile.findUniqueOrThrow({
      where: { id: booking.lawyerId },
      select: { member: { select: { userId: true } } },
    });
    this.realtime.toLawyer(booking.lawyerId, "request");
    await this.push.send({
      userId: lawyer.member.userId,
      title: "Someone wants to talk now",
      body: `${booking.clientName}, ${minutes} minutes. Answer within ${TALK_NOW_ACCEPT_SECONDS} seconds.`,
      url: "/portal",
      tag: "talk-now",
    });
    await this.queue
      .later("talknow.expire", { bookingId: booking.id }, TALK_NOW_ACCEPT_SECONDS * 1000 + 500)
      .catch((error: unknown) => this.logger.error((error as Error).message));
    return { token: this.token(reference) };
  }

  // ── Lawyer: the incoming request (P-20) ───────────────────────────────────────────────────

  async incoming(user: FirmUser): Promise<IncomingRequestDto | null> {
    if (!user.lawyerId) return null;
    const now = new Date();
    const booking = await this.db.booking.findFirst({
      where: {
        firmId: user.firmId,
        lawyerId: user.lawyerId,
        type: "instant",
        status: "requested",
        acceptBy: { gt: now },
      },
    });
    if (!booking?.acceptBy) return null;
    return {
      id: booking.id,
      clientName: booking.clientName,
      summary: booking.summary,
      serviceName: booking.serviceName,
      minutes: booking.blockMinutes ?? 0,
      pricePence: booking.pricePence,
      isNewClient: booking.isNewClient,
      acceptBy: booking.acceptBy.toISOString(),
      now: now.toISOString(),
    };
  }

  /** Only the lawyer who was asked can answer. */
  private async asked(user: FirmUser, id: string): Promise<Booking> {
    const booking = user.lawyerId
      ? await this.db.booking.findFirst({
          where: { id, firmId: user.firmId, lawyerId: user.lawyerId, type: "instant" },
        })
      : null;
    if (!booking) throw new NotFoundException("Request not found");
    return booking;
  }

  async accept(user: FirmUser, id: string): Promise<void> {
    const booking = await this.asked(user, id);
    const now = new Date();
    if (booking.status === "requested" && booking.acceptBy && booking.acceptBy <= now) {
      await this.close(booking, "expire");
    }
    const joinBy = new Date(now.getTime() + TALK_NOW_JOIN_MINUTES * MINUTE);
    const accepted = await this.db.booking.updateMany({
      where: { id, status: "requested", acceptBy: { gt: now } },
      data: { status: nextStatus("requested", "accept"), joinBy },
    });
    if (accepted.count === 0) {
      throw new ConflictException("This request has ended. The client was not charged.");
    }
    await this.db.bookingEvent.create({
      data: {
        bookingId: id,
        firmId: booking.firmId,
        type: "accepted",
        note: `The lawyer accepted. Both have ${TALK_NOW_JOIN_MINUTES} minutes to join`,
      },
    });
    this.realtime.toBooking(id);
    // In case the client's page is closed: the link to the room, by email.
    await this.notifications.email({
      to: booking.clientEmail,
      firmId: booking.firmId,
      subject: "Your lawyer is ready: join the call now",
      text: [
        `Hi ${booking.clientName},`,
        "",
        `Your lawyer accepted. Join within ${TALK_NOW_JOIN_MINUTES} minutes:`,
        this.notifications.link(`/booking/${this.token(booking.reference)}/call`),
        "",
        "Your card is charged only when you are both in the call.",
        "",
        ...SIGN_OFF,
      ].join("\n"),
    });
    // The video clock decides the no-show once the joining time is up.
    await this.queue
      .later("video.tick", {}, TALK_NOW_JOIN_MINUTES * MINUTE + 1000)
      .catch((error: unknown) => this.logger.error((error as Error).message));
  }

  async decline(user: FirmUser, id: string): Promise<void> {
    const booking = await this.asked(user, id);
    if (booking.status !== "requested") {
      throw new ConflictException("This request has ended. The client was not charged.");
    }
    await this.close(booking, "decline");
  }

  /** 60 seconds passed with no answer. Asking early, or twice, changes nothing. */
  async expire(bookingId: string, now = new Date()): Promise<void> {
    const booking = await this.db.booking.findUnique({ where: { id: bookingId } });
    if (booking?.status !== "requested" || !booking.acceptBy || booking.acceptBy > now) return;
    await this.close(booking, "expire");
  }

  /**
   * Ends a talk-now booking that never became a call: declined, ran out, or someone did not
   * join. The card hold is released, nothing is owed, and the lawyer is free again.
   */
  private async close(
    booking: Booking,
    move: Extract<BookingMove, "decline" | "expire" | "client_no_show" | "firm_no_show">,
  ): Promise<boolean> {
    const from = move === "decline" || move === "expire" ? "requested" : "confirmed";
    const done = await this.db.booking.updateMany({
      where: { id: booking.id, status: from },
      data: { status: nextStatus(from, move), feeStatus: "void" },
    });
    if (done.count === 0) return false;
    const notes = {
      decline: "The lawyer declined",
      expire: `The lawyer did not answer within ${TALK_NOW_ACCEPT_SECONDS} seconds`,
      client_no_show: `The client did not join within ${TALK_NOW_JOIN_MINUTES} minutes`,
      firm_no_show: `The lawyer did not join within ${TALK_NOW_JOIN_MINUTES} minutes`,
    } as const;
    const types = {
      decline: "declined",
      expire: "expired",
      client_no_show: "client_no_show",
      firm_no_show: "firm_no_show",
    } as const;
    await this.db.bookingEvent.create({
      data: {
        bookingId: booking.id,
        firmId: booking.firmId,
        type: types[move],
        note: `${notes[move]}. Card hold released, no charge`,
      },
    });
    await this.releaseHold(booking);
    await this.presence.release(booking.lawyerId);
    this.realtime.toBooking(booking.id);
    this.realtime.toLawyer(booking.lawyerId, "request");
    return true;
  }

  private async releaseHold(booking: Pick<Booking, "id" | "firmId">): Promise<void> {
    const checkout = await this.db.checkout.findUnique({
      where: { bookingId: booking.id },
      select: { stripePaymentIntentId: true },
    });
    if (!checkout?.stripePaymentIntentId) return;
    try {
      await this.stripe.cancelPayment(checkout.stripePaymentIntentId);
    } catch (error) {
      this.logger.error(`Booking ${booking.id}: hold not released: ${(error as Error).message}`);
      await this.db.bookingEvent.create({
        data: {
          bookingId: booking.id,
          firmId: booking.firmId,
          type: "hold_release_failed",
          note: "Stripe did not release the card hold. Check it in Stripe.",
        },
      });
    }
  }

  // ── Called by the video clock ─────────────────────────────────────────────────────────────

  /** PRD 5.4.4: someone was missing when the joining time ran out. No charge either way. */
  async noShow(booking: Booking, side: "client" | "firm"): Promise<void> {
    const closed = await this.close(booking, side === "firm" ? "firm_no_show" : "client_no_show");
    if (!closed) return;
    await this.notifications.email({
      to: booking.clientEmail,
      firmId: booking.firmId,
      subject: "Your call did not start: no charge",
      text: [
        `Hi ${booking.clientName},`,
        "",
        side === "firm"
          ? "We are sorry: the lawyer did not join the call in time."
          : `You did not join the call within ${TALK_NOW_JOIN_MINUTES} minutes, so it was closed.`,
        "The hold on your card has been released and you have not been charged.",
        `You can talk to another lawyer here: ${this.notifications.link("/find?online=1")}`,
        "",
        ...SIGN_OFF,
      ].join("\n"),
    });
  }

  /**
   * PRD 5.4.5: both are in the room. The clock starts now for the minutes bought, and the
   * held money is taken. The booking is already in progress when this is called.
   */
  async started(bookingId: string, now = new Date()): Promise<void> {
    const booking = await this.db.booking.findUniqueOrThrow({ where: { id: bookingId } });
    const minutes = booking.blockMinutes ?? 15;
    try {
      await this.db.booking.update({
        where: { id: bookingId },
        data: { startsAt: now, endsAt: new Date(now.getTime() + minutes * MINUTE) },
      });
    } catch (error) {
      // Later than the time kept for it: the call keeps the end time it had.
      this.logger.warn(`Booking ${bookingId}: start time not moved: ${(error as Error).message}`);
    }
    const checkout = await this.db.checkout.findUnique({
      where: { bookingId },
      select: { stripePaymentIntentId: true },
    });
    if (checkout?.stripePaymentIntentId) {
      try {
        await this.stripe.capturePayment(checkout.stripePaymentIntentId);
        await this.db.payment.create({
          data: {
            bookingId,
            firmId: booking.firmId,
            stripePaymentIntentId: checkout.stripePaymentIntentId,
            amountPence: booking.chargedPence,
            applicationFeePence: booking.applicationFeePence,
          },
        });
        await this.db.bookingEvent.create({
          data: {
            bookingId,
            firmId: booking.firmId,
            type: "paid",
            note: `Card charged ${pounds(booking.chargedPence)}`,
          },
        });
      } catch (error) {
        this.logger.error(`Booking ${bookingId}: not charged: ${(error as Error).message}`);
        await this.db.bookingEvent.create({
          data: {
            bookingId,
            firmId: booking.firmId,
            type: "payment_failed",
            note: "Stripe did not take the held payment. Check it in Stripe.",
          },
        });
      }
    }
    this.realtime.toBooking(bookingId);
    await this.queue
      .later("video.tick", {}, minutes * MINUTE + 1000)
      .catch((error: unknown) => this.logger.error((error as Error).message));
  }

  /** The call is over: the lawyer can take the next one. */
  async ended(booking: Pick<Booking, "id" | "lawyerId">): Promise<void> {
    await this.presence.release(booking.lawyerId);
    this.realtime.toBooking(booking.id);
    this.realtime.toLawyer(booking.lawyerId, "presence");
  }

  /**
   * Every minute, as a safety net behind the exact timers: requests nobody answered, holds for
   * clients who left the payment screen, and lawyers whose app has been closed for 15 minutes.
   */
  async sweep(now = new Date()): Promise<void> {
    const unanswered = await this.db.booking.findMany({
      where: { type: "instant", status: "requested", acceptBy: { lte: now } },
      select: { id: true },
      take: 200,
    });
    for (const booking of unanswered) {
      await this.expire(booking.id, now).catch((error: unknown) =>
        this.logger.error(`Booking ${booking.id}: ${(error as Error).message}`),
      );
    }
    await this.abandon({ expiresAt: { lte: now } });
    // A lawyer left busy with nothing in hand (the server stopped mid-request, say) is freed.
    const busy = await this.presence.busyLawyerIds();
    if (busy.length > 0) {
      const inHand = await this.db.booking.findMany({
        where: { lawyerId: { in: busy }, type: "instant", status: { in: [...LIVE_STATUSES] } },
        select: { lawyerId: true },
      });
      const working = new Set(inHand.map((booking) => booking.lawyerId));
      for (const lawyerId of busy) {
        if (!working.has(lawyerId)) await this.presence.release(lawyerId);
      }
    }
    for (const lawyerId of await this.presence.sweep(now.getTime())) {
      this.realtime.toLawyer(lawyerId, "presence");
    }
  }
}
