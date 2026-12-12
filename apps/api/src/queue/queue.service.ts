import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { APP_CONFIG, type AppConfig } from "../config.js";

type Handler = (data: unknown) => Promise<void>;

const QUEUE_NAME = "getalawyer";

/**
 * Slow work (emails, SMS, PDFs, timers) goes through here, never inside a request.
 * One BullMQ queue and worker live in the API process. Without Redis (tests) jobs run inline.
 */
@Injectable()
export class QueueService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger("Queue");
  private readonly handlers = new Map<string, Handler>();
  private queue: Queue | null = null;
  private worker: Worker | null = null;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  register(name: string, handler: Handler): void {
    this.handlers.set(name, handler);
  }

  async add(name: string, data: unknown): Promise<void> {
    if (!this.queue) {
      await this.run(name, data);
      return;
    }
    await this.queue.add(name, data, {
      attempts: 3,
      backoff: { type: "exponential", delay: 30_000 },
      removeOnComplete: 1000,
      removeOnFail: 5000,
    });
  }

  /**
   * Runs a job once, after a wait: the talk-now timers (S-02). With no Redis (tests) nothing
   * is scheduled; the every-minute sweeps and reads catch up instead.
   */
  async later(name: string, data: unknown, delayMs: number): Promise<void> {
    if (!this.queue) return;
    await this.queue.add(name, data, {
      delay: delayMs,
      attempts: 3,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: 1000,
      removeOnFail: 5000,
    });
  }

  private readonly repeating = new Map<string, number>();

  /** Runs a registered job again and again. Nothing repeats in tests or with no Redis. */
  every(name: string, minutes: number): void {
    this.repeating.set(name, minutes);
  }

  private async run(name: string, data: unknown): Promise<void> {
    const handler = this.handlers.get(name);
    if (!handler) throw new Error(`No queue handler for "${name}"`);
    await handler(data);
  }

  onApplicationBootstrap(): void {
    if (!this.config.redisUrl) return;
    // BullMQ needs ready-made clients in an ESM app; the worker needs its own blocking connection.
    const redis = () => new Redis(this.config.redisUrl as string, { maxRetriesPerRequest: null });
    this.queue = new Queue(QUEUE_NAME, { connection: redis() });
    this.worker = new Worker(QUEUE_NAME, (job) => this.run(job.name, job.data), {
      connection: redis(),
      concurrency: 2,
    });
    this.worker.on("failed", (job, error) =>
      this.logger.error(`Job ${job?.name ?? "?"} failed: ${error.message}`),
    );
    if (!this.config.schedulerEnabled) return;
    for (const [name, minutes] of this.repeating) {
      void this.queue
        .upsertJobScheduler(
          name,
          { every: minutes * 60_000 },
          { name, opts: { removeOnComplete: 50, removeOnFail: 200 } },
        )
        .catch((error: unknown) =>
          this.logger.error(`Could not schedule ${name}: ${(error as Error).message}`),
        );
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
  }
}
