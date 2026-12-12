import { BadRequestException, Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import type { PushStateDto, PushSubscriptionInput } from "@gal/shared";
import { sendNotification } from "web-push";
import { APP_CONFIG, type AppConfig } from "../config.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { QueueService } from "../queue/queue.service.js";

export interface PushMessage {
  userId: string;
  title: string;
  body: string;
  /** The page a tap opens. */
  url: string;
  /** A newer alert with the same tag replaces the older one. */
  tag: string;
}

/**
 * The server sends to whatever address a browser hands over, so only the real push services
 * are accepted: otherwise this would be a way to make the server call any address.
 */
const PUSH_HOSTS = [
  "fcm.googleapis.com",
  ".push.services.mozilla.com",
  ".notify.windows.com",
  ".push.apple.com",
];
const allowedHost = (endpoint: string): boolean => {
  const { hostname } = new URL(endpoint);
  return PUSH_HOSTS.some((host) =>
    host.startsWith(".") ? hostname.endsWith(host) : hostname === host,
  );
};

/** Web push (S-16): alerts that reach a lawyer's device with the app closed. Sent from the queue. */
@Injectable()
export class PushService implements OnModuleInit {
  private readonly logger = new Logger("Push");

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(QueueService) private readonly queue: QueueService,
  ) {}

  onModuleInit(): void {
    this.queue.register("push", (data) => this.deliver(data as PushMessage));
  }

  private get keys(): { publicKey: string; privateKey: string } | null {
    const { vapidPublicKey, vapidPrivateKey } = this.config;
    return vapidPublicKey && vapidPrivateKey
      ? { publicKey: vapidPublicKey, privateKey: vapidPrivateKey }
      : null;
  }

  state(): PushStateDto {
    return { publicKey: this.keys?.publicKey ?? null };
  }

  /** One row per device. A device that changes hands moves to the person now logged in. */
  async subscribe(userId: string, input: PushSubscriptionInput): Promise<void> {
    if (!allowedHost(input.endpoint)) {
      throw new BadRequestException("This browser's push service is not supported.");
    }
    const data = { userId, p256dh: input.keys.p256dh, auth: input.keys.auth };
    await this.db.pushSubscription.upsert({
      where: { endpoint: input.endpoint },
      create: { endpoint: input.endpoint, ...data },
      update: data,
    });
  }

  async unsubscribe(userId: string, endpoint: string): Promise<void> {
    await this.db.pushSubscription.deleteMany({ where: { userId, endpoint } });
  }

  /** The action that alerts someone still succeeds if the queue cannot take it. */
  async send(message: PushMessage): Promise<void> {
    try {
      await this.queue.add("push", message);
    } catch (error) {
      this.logger.error(`Could not queue a push alert: ${(error as Error).message}`);
    }
  }

  /** Public for tests. A device that has gone away is forgotten. */
  async deliver(message: PushMessage): Promise<void> {
    const keys = this.keys;
    const devices = await this.db.pushSubscription.findMany({ where: { userId: message.userId } });
    if (!keys || devices.length === 0) {
      this.logger.log(`PUSH (not sent: ${keys ? "no device" : "no keys"}) ${message.title}`);
      return;
    }
    const address = /<([^>]+)>/.exec(this.config.mailFrom)?.[1] ?? this.config.mailFrom;
    const payload = JSON.stringify({
      title: message.title,
      body: message.body,
      url: message.url,
      tag: message.tag,
    });
    for (const device of devices) {
      try {
        await sendNotification(
          { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
          payload,
          { vapidDetails: { subject: `mailto:${address}`, ...keys }, TTL: 60, urgency: "high" },
        );
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await this.db.pushSubscription.deleteMany({ where: { id: device.id } });
        } else {
          this.logger.warn(`Push to a device failed: ${(error as Error).message}`);
        }
      }
    }
  }
}
