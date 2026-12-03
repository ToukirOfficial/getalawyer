import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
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
