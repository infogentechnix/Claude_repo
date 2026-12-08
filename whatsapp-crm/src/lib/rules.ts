// Business rules that make the inbox "smart" and keep the number compliant.

/** WhatsApp only allows free-form replies within 24h of the customer's last message. */
export const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

export type ServiceWindow = { open: boolean; expiresAt: Date | null; msLeft: number };

export function serviceWindow(lastInboundAt: Date | string | null | undefined, now: Date = new Date()): ServiceWindow {
  if (!lastInboundAt) return { open: false, expiresAt: null, msLeft: 0 };
  const expiresAt = new Date(new Date(lastInboundAt).getTime() + SERVICE_WINDOW_MS);
  const msLeft = Math.max(0, expiresAt.getTime() - now.getTime());
  return { open: msLeft > 0, expiresAt, msLeft };
}

export function formatTimeLeft(msLeft: number): string {
  const h = Math.floor(msLeft / 3_600_000);
  const m = Math.floor((msLeft % 3_600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

const OPT_OUT = new Set(["stop", "stop all", "unsubscribe", "opt out", "optout", "cancel"]);
const OPT_IN = new Set(["start", "unstop", "subscribe", "opt in", "optin"]);

function normalise(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ").trim();
}

/** Detects a whole-message STOP / START keyword. */
export function optKeyword(text: string): "out" | "in" | null {
  const t = normalise(text);
  if (OPT_OUT.has(t)) return "out";
  if (OPT_IN.has(t)) return "in";
  return null;
}

export type AutoReplyRule = { keyword: string; match_type: "exact" | "contains"; reply: string; active: boolean };

export function matchAutoReply(text: string, rules: AutoReplyRule[]): AutoReplyRule | null {
  const t = normalise(text);
  for (const rule of rules) {
    if (!rule.active) continue;
    const k = normalise(rule.keyword);
    if (!k) continue;
    if (rule.match_type === "exact" ? t === k : ` ${t} `.includes(` ${k} `)) return rule;
  }
  return null;
}

/** Splits "vip, lead ,VIP" into ["vip","lead"]. */
export function parseTags(input: string): string[] {
  const tags = input
    .split(",")
    .map((t) => t.trim().toLowerCase().slice(0, 40))
    .filter(Boolean);
  return [...new Set(tags)].slice(0, 30);
}

/** Normalises a phone number to WhatsApp's wa_id form (digits, country code, no +). */
export function toWaId(input: string): string | null {
  const digits = input.replace(/[\s\-().]/g, "").replace(/^\+/, "").replace(/^00/, "");
  return /^[0-9]{6,20}$/.test(digits) ? digits : null;
}
