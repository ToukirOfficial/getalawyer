import { ForbiddenException } from "@nestjs/common";
import type { AuthUser } from "./decorators.js";

export const LINKED_FIRM_MESSAGE =
  "This is your linked firm, so you cannot act on it. It needs another member of staff.";

/**
 * PRD 5.13 (S-24): platform staff never act on the firm they own or work for: no approval,
 * rejection, check, re-check, suspension, refund, dispute or fee-appeal decision, and no
 * read-only view of its portal.
 */
export function assertNotLinked(actor: AuthUser, firmId: string): void {
  if (actor.linkedFirmId && actor.linkedFirmId === firmId) {
    throw new ForbiddenException(LINKED_FIRM_MESSAGE);
  }
}
