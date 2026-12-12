import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import {
  NOTIFICATION_KEYS,
  NOTIFICATION_LABELS,
  type NotificationKey,
  type NotificationPrefDto,
  type NotificationPrefsInput,
} from "@gal/shared";
import { APP_CONFIG, type AppConfig } from "../config.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { QueueService } from "../queue/queue.service.js";

export interface Email {
  to: string;
  subject: string;
  text: string;
  firmId?: string;
}

export interface Sms {
  to: string;
  text: string;
  firmId?: string;
}

/**
 * Email and SMS go on the queue. Until go-live nothing is really sent: each message is saved
 * in the `Message` table (admin reads it there) and written to the API log.
 */
@Injectable()
export class NotificationsService implements OnModuleInit {
  private readonly logger = new Logger("Messages");

  constructor(
    @Inject(QueueService) private readonly queue: QueueService,
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    this.queue.register("email", (data) => this.deliverEmail(data as Email));
    this.queue.register("sms", (data) => this.deliverSms(data as Sms));
  }

  /** The action that sends a message still succeeds if the queue cannot take it. */
  async email(email: Email): Promise<void> {
    await this.enqueue("email", email);
  }

  async sms(sms: Sms): Promise<void> {
    await this.enqueue("sms", sms);
  }

  link(path: string): string {
    return `${this.config.publicUrl}${path}`;
  }

  /** The owner and firm admins of a firm: who hears about approvals, documents and money. */
  async firmManagers(firmId: string): Promise<string[]> {
    const members = await this.db.firmMember.findMany({
      where: { firmId, removedAt: null, role: { in: ["owner", "admin"] } },
      select: { user: { select: { email: true } } },
    });
    return members.map((member) => member.user.email);
  }

  async platformAdmins(): Promise<string[]> {
    const admins = await this.db.user.findMany({
      where: { platformRole: "admin", status: "active" },
      select: { email: true },
    });
    return admins.map((admin) => admin.email);
  }

  // ── P-30: what each member chose to hear about ─────────────────────────────────────────

  /** Every kind the member can choose, with their choice. Missing rows mean "on". */
  async prefs(
    userId: string,
    opts: { manager: boolean; lawyer: boolean },
  ): Promise<NotificationPrefDto[]> {
    const rows = await this.db.notificationPref.findMany({ where: { userId } });
    return NOTIFICATION_KEYS.filter(
      (key) => opts.manager || !NOTIFICATION_LABELS[key].managersOnly,
    ).map((key) => {
      const row = rows.find((r) => r.key === key);
      const hasPush = NOTIFICATION_LABELS[key].push && opts.lawyer;
      return { key, email: row?.email ?? true, push: hasPush ? (row?.push ?? true) : null };
    });
  }

  async savePrefs(userId: string, input: NotificationPrefsInput): Promise<void> {
    await this.db.$transaction(
      input.prefs.map((pref) =>
        this.db.notificationPref.upsert({
          where: { userId_key: { userId, key: pref.key } },
          create: { userId, key: pref.key, email: pref.email, push: pref.push },
          update: { email: pref.email, push: pref.push },
        }),
      ),
    );
  }

  /** The addresses left after taking out members who switched this email off. */
  async wantEmail(addresses: string[], key: NotificationKey): Promise<string[]> {
    const off = await this.db.notificationPref.findMany({
      where: { key, email: false, user: { email: { in: addresses } } },
      select: { user: { select: { email: true } } },
    });
    const muted = new Set(off.map((row) => row.user.email));
    return addresses.filter((address) => !muted.has(address));
  }

  async wantPush(userId: string, key: NotificationKey): Promise<boolean> {
    const row = await this.db.notificationPref.findUnique({
      where: { userId_key: { userId, key } },
      select: { push: true },
    });
    return row?.push ?? true;
  }

  /** The same email to several people, one message each. */
  async emailAll(to: string[], email: Omit<Email, "to">): Promise<void> {
    for (const address of new Set(to)) await this.email({ ...email, to: address });
  }

  private async enqueue(name: "email" | "sms", data: Email | Sms): Promise<void> {
    try {
      await this.queue.add(name, data);
    } catch (error) {
      this.logger.error(`Could not queue an ${name}: ${(error as Error).message}`);
    }
  }

  /** Public for tests, which read sent mail here. */
  async deliverEmail(email: Email): Promise<void> {
    await this.db.message.create({
      data: {
        channel: "email",
        to: email.to,
        subject: email.subject,
        body: email.text,
        firmId: email.firmId ?? null,
      },
    });
    this.logger.log(
      `EMAIL\nTo: ${email.to}\nFrom: ${this.config.mailFrom}\nSubject: ${email.subject}\n\n${email.text}\n`,
    );
  }

  async deliverSms(sms: Sms): Promise<void> {
    await this.db.message.create({
      data: { channel: "sms", to: sms.to, body: sms.text, firmId: sms.firmId ?? null },
    });
    this.logger.log(`SMS\nTo: ${sms.to}\n\n${sms.text}\n`);
  }
}
