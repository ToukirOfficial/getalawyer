import type { Server as HttpServer } from "node:http";
import { Inject, Injectable, Logger, type OnModuleDestroy } from "@nestjs/common";
import { Server } from "socket.io";
import { ACCESS_COOKIE, TokenService } from "../auth/token.service.js";
import { hashToken } from "../bookings/booking-link.js";
import { APP_CONFIG, type AppConfig } from "../config.js";
import { PresenceService } from "../directory/presence.service.js";
import { PrismaService } from "../prisma/prisma.module.js";

/** What a page is told. It carries no details: the page asks the API again with its login. */
export type RealtimeEvent = "request" | "booking" | "presence";

const cookie = (header: string | undefined, name: string): string | undefined =>
  header
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);

/**
 * Socket.IO (S-04): tells open pages that something changed, so nobody waits for a poll.
 * A lawyer's socket is their login cookie; a client's is their booking link. Each socket only
 * hears about its own lawyer or its own booking, and an open lawyer app counts as a heartbeat.
 */
@Injectable()
export class RealtimeService implements OnModuleDestroy {
  private readonly logger = new Logger("Realtime");
  private io: Server | null = null;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(TokenService) private readonly tokens: TokenService,
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(PresenceService) private readonly presence: PresenceService,
  ) {}

  /** Called once the HTTP server exists. Tests do not attach, so sending does nothing there. */
  attach(server: HttpServer): void {
    const origins = new Set(this.config.webOrigins);
    this.io = new Server(server, {
      path: "/socket.io",
      addTrailingSlash: false,
      serveClient: false,
      cors: { origin: this.config.webOrigins, credentials: true },
      // A browser always says where it comes from; only our own site may connect.
      allowRequest: (request, decide) =>
        decide(null, !request.headers.origin || origins.has(request.headers.origin)),
    });
    this.io.use((socket, next) => {
      this.rooms(socket.handshake.headers.cookie, socket.handshake.auth as { booking?: unknown })
        .then((found) => {
          if (!found) return next(new Error("Not allowed"));
          socket.data = found;
          void socket.join(found.room);
          next();
        })
        .catch(() => next(new Error("Not allowed")));
    });
    this.io.on("connection", (socket) => {
      const { lawyerId } = socket.data as { lawyerId: string | null };
      if (!lawyerId) return;
      void this.presence.beat(lawyerId);
      socket.on("beat", () => void this.presence.beat(lawyerId));
    });
  }

  private async rooms(
    cookies: string | undefined,
    auth: { booking?: unknown },
  ): Promise<{ room: string; lawyerId: string | null } | null> {
    if (typeof auth.booking === "string" && auth.booking.length >= 20) {
      const booking = await this.db.booking.findUnique({
        where: { tokenHash: hashToken(auth.booking) },
        select: { id: true },
      });
      return booking ? { room: `booking:${booking.id}`, lawyerId: null } : null;
    }
    const token = await this.tokens.verifyAccessToken(cookie(cookies, ACCESS_COOKIE));
    if (!token) return null;
    const lawyer = await this.db.lawyerProfile.findFirst({
      where: {
        member: {
          removedAt: null,
          user: {
            id: token.userId,
            status: "active",
            platformRole: null,
            sessions: {
              some: { familyId: token.sessionId, revokedAt: null, expiresAt: { gt: new Date() } },
            },
          },
        },
      },
      select: { id: true },
    });
    return lawyer ? { room: `lawyer:${lawyer.id}`, lawyerId: lawyer.id } : null;
  }

  toLawyer(lawyerId: string, event: RealtimeEvent): void {
    this.io?.to(`lawyer:${lawyerId}`).emit(event);
  }

  toBooking(bookingId: string, event: RealtimeEvent = "booking"): void {
    this.io?.to(`booking:${bookingId}`).emit(event);
  }

  async onModuleDestroy(): Promise<void> {
    await this.io?.close().catch((error: unknown) => this.logger.warn((error as Error).message));
  }
}
