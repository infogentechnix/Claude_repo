// Lead capture: tracked WhatsApp links, QR codes, the website button and the
// hosted form. The code format must match supabase/migrations/0007_lead_capture.sql.
import { LEAD_SOURCES, type LeadSource } from "./leads";

// No 0/O or 1/I, so a code read off a poster is not misread.
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/;
const CODE_LENGTH = 6;

export function newLinkCode(): string {
  const out: string[] = [];
  const buf = new Uint8Array(1);
  while (out.length < CODE_LENGTH) {
    crypto.getRandomValues(buf);
    // 256 = 8 × 32, so every character is equally likely.
    out.push(CODE_ALPHABET[buf[0] % CODE_ALPHABET.length]);
  }
  return out.join("");
}

export const refTag = (code: string) => `[ref ${code}]`;

export function prefillWithRef(prefill: string, code: string): string {
  const text = prefill.trim() || "Hi!";
  return text.includes(refTag(code)) ? text : `${text} ${refTag(code)}`;
}

export const waMeUrl = (number: string, text: string) => `https://wa.me/${number}?text=${encodeURIComponent(text)}`;

// Accepts 04xx xxx xxx, (02) xxxx xxxx, +61… and other international numbers;
// returns digits only with the country code, or null.
export function normaliseAuMobile(raw: string): string | null {
  const trimmed = raw.trim();
  if (/[^\d\s()+.-]/.test(trimmed)) return null;
  let digits = trimmed.replace(/\D/g, "");
  if (!trimmed.startsWith("+") && digits.startsWith("0")) digits = `61${digits.slice(1)}`;
  return /^[0-9]{8,15}$/.test(digits) ? digits : null;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function websiteSnippet(linkUrl: string, label = "Chat with us on WhatsApp"): string {
  return [
    `<a href="${escapeHtml(linkUrl)}" target="_blank" rel="noopener"`,
    `   style="display:inline-flex;align-items:center;gap:8px;padding:12px 18px;border-radius:999px;background:#25D366;color:#fff;font:600 16px system-ui,sans-serif;text-decoration:none">`,
    `  ${escapeHtml(label)}`,
    `</a>`,
  ].join("\n");
}

export const linkSources = Object.fromEntries(
  Object.entries(LEAD_SOURCES).filter(([k]) => k !== "unknown" && k !== "whatsapp"),
) as Record<Exclude<LeadSource, "unknown" | "whatsapp">, string>;
