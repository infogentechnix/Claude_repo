import { createHash } from "node:crypto";

/** One limit: at most `max` attempts per `windowSeconds` for a key. */
export type Limit = { scope: string; value: string; max: number; windowSeconds: number };

/** Records a hit and answers whether the key is now over its limit. */
export type HitStore = {
  hit(keyHash: string, max: number, windowSeconds: number): Promise<boolean>;
  clear(keyHash: string): Promise<void>;
};

const FIFTEEN_MIN = 15 * 60;
const ONE_HOUR = 60 * 60;

/** Sign-in: 5 tries per email and 20 per IP every 15 minutes. */
export function signInLimits(email: string, ip: string): Limit[] {
  return [
    { scope: "signin:email", value: email.trim().toLowerCase(), max: 5, windowSeconds: FIFTEEN_MIN },
    { scope: "signin:ip", value: ip, max: 20, windowSeconds: FIFTEEN_MIN },
  ];
}

/** Sign-up: 5 accounts per IP per hour. */
export function signUpLimits(ip: string): Limit[] {
  return [{ scope: "signup:ip", value: ip, max: 5, windowSeconds: ONE_HOUR }];
}

/** Password-reset emails: a few per address and per network each hour. */
export function resetLimits(email: string, ip: string): Limit[] {
  return [
    { scope: "reset:email", value: email.trim().toLowerCase(), max: 3, windowSeconds: ONE_HOUR },
    { scope: "reset:ip", value: ip, max: 10, windowSeconds: ONE_HOUR },
  ];
}

/** Public lead form: a few submissions per network, and a cap per link, each hour. */
export function leadFormLimits(ip: string, code: string): Limit[] {
  return [
    { scope: "leadform:ip", value: ip, max: 5, windowSeconds: ONE_HOUR },
    { scope: "leadform:code", value: code, max: 200, windowSeconds: ONE_HOUR },
  ];
}

export function keyHash(limit: Pick<Limit, "scope" | "value">): string {
  return createHash("sha256").update(`${limit.scope}:${limit.value}`).digest("hex");
}

/**
 * Counts one attempt against every limit. Returns true when any is exceeded.
 * Fails closed: if the store errors, the attempt is treated as limited.
 */
export async function overLimit(store: HitStore, limits: Limit[]): Promise<boolean> {
  try {
    const results = await Promise.all(limits.map((l) => store.hit(keyHash(l), l.max, l.windowSeconds)));
    return results.some(Boolean);
  } catch {
    return true;
  }
}

/** The client's IP as Cloudflare (or a standard proxy) reports it. */
export function clientIp(h: { get(name: string): string | null }): string {
  const ip = h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "";
  return ip.trim().slice(0, 64) || "unknown";
}
