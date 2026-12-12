import { createHash, createHmac } from "node:crypto";

/**
 * The secret in a client's booking link. It is worked out from the booking's reference with
 * the server's key, so a later email (a reminder, say) can carry the same link. Only its hash
 * is stored, so the database alone never opens a booking page.
 */
export function linkToken(key: Uint8Array, reference: string): string {
  return createHmac("sha256", key).update(`booking-link:${reference}`).digest("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
