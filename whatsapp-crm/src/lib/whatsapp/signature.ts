import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Checks Meta's X-Hub-Signature-256 header: an HMAC-SHA256 of the raw request
 * body keyed with the app secret. Without this check anyone who learns the
 * webhook URL could inject fake customer messages.
 */
export function verifyMetaSignature(rawBody: Buffer | string, header: string | null, appSecret: string): boolean {
  if (!appSecret || !header || !header.startsWith("sha256=")) return false;
  const given = Buffer.from(header.slice("sha256=".length), "hex");
  const expected = createHmac("sha256", appSecret).update(rawBody).digest();
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Constant-time string comparison for the webhook verify token. */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
