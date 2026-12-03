import { BadRequestException, Inject, Injectable, Logger } from "@nestjs/common";
import { APP_CONFIG, type AppConfig } from "../config.js";

/** Cloudflare Turnstile, checked on the server for every public form. */
@Injectable()
export class TurnstileService {
  private readonly logger = new Logger("Turnstile");

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  async verify(token: string | undefined, ip: string | undefined): Promise<void> {
    if (!this.config.turnstileSecret) return;
    if (!token) throw new BadRequestException("Please complete the security check");
    const body = new URLSearchParams({ secret: this.config.turnstileSecret, response: token });
    if (ip) body.set("remoteip", ip);
    try {
      const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        body,
        signal: AbortSignal.timeout(8000),
      });
      const result = (await response.json()) as { success?: boolean };
      if (result.success) return;
    } catch (error) {
      this.logger.warn(`Turnstile check failed: ${(error as Error).message}`);
    }
    throw new BadRequestException("The security check failed. Please try again");
  }
}
