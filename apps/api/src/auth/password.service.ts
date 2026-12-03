import { Injectable } from "@nestjs/common";
import argon2 from "argon2";

// OWASP's suggested argon2id settings: 19 MiB of memory, 2 passes, 1 thread.
const OPTIONS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

@Injectable()
export class PasswordService {
  private dummyHash: Promise<string> | null = null;

  hash(password: string): Promise<string> {
    return argon2.hash(password, OPTIONS);
  }

  async verify(hash: string, password: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, password);
    } catch {
      return false;
    }
  }

  /**
   * Does the same work as a real check when the account does not exist, so the
   * response time does not reveal which emails are registered.
   */
  async verifyAgainstNothing(password: string): Promise<false> {
    this.dummyHash ??= this.hash("no-such-account");
    await this.verify(await this.dummyHash, password);
    return false;
  }
}
