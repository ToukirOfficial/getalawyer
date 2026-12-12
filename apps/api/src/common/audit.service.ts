import { Inject, Injectable } from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.module.js";
import type { AuthUser } from "./decorators.js";

export interface AuditEntry {
  /** Null = the system did it (a scheduled job). */
  actor: Pick<AuthUser, "id" | "role"> | null;
  action: string;
  entity: string;
  entityId?: string;
  firmId?: string | null;
  /** Ids and plain values only: never passwords, tokens or client details. */
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
}

/** Writes who did what and when. Pass `tx` to write inside the same transaction as the change. */
@Injectable()
export class AuditService {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  async log(entry: AuditEntry, tx: Prisma.TransactionClient = this.db): Promise<void> {
    await tx.auditLog.create({
      data: {
        actorId: entry.actor?.id ?? null,
        actorRole: entry.actor?.role ?? "system",
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId ?? null,
        firmId: entry.firmId ?? null,
        before: entry.before,
        after: entry.after,
      },
    });
  }
}
