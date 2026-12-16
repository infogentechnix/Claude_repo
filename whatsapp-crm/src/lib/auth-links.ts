import type { EmailOtpType } from "@supabase/supabase-js";

// Helpers for the links Supabase emails (sign-up confirmation, password reset).

/** In-app pages an email link may land on. Anything else goes to the inbox. */
const NEXT_PAGES = ["/reset-password", "/onboarding", "/inbox"] as const;

export function safeNext(raw: string | null | undefined): string {
  return NEXT_PAGES.find((page) => page === raw) ?? "/inbox";
}

const EMAIL_OTP_TYPES: readonly EmailOtpType[] = ["signup", "invite", "magiclink", "recovery", "email_change", "email"];

export function isEmailOtpType(value: string | null | undefined): value is EmailOtpType {
  return EMAIL_OTP_TYPES.some((t) => t === value);
}

/**
 * The site's own origin, for links in emails. SITE_URL wins, so a forged Host
 * header cannot steer the link; request headers are the fallback for local dev.
 * Supabase also refuses any redirect that is not on its allowed list.
 */
export function siteOrigin(configured: string | undefined, h: { get(name: string): string | null }): string {
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // fall through to the request headers
    }
  }
  const proto = h.get("x-forwarded-proto") === "http" ? "http" : "https";
  return `${proto}://${h.get("host") ?? "localhost:3000"}`;
}

export function confirmUrl(origin: string, next: string): string {
  return `${origin}/auth/confirm?next=${encodeURIComponent(safeNext(next))}`;
}
