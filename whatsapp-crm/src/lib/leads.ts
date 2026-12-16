// Lead tracking vocabulary and dashboard periods. The value lists must match
// the check constraints in supabase/migrations/0006_leads.sql.

export const LEAD_SOURCES = {
  whatsapp: "WhatsApp message",
  website: "Website",
  qr_code: "QR code",
  facebook_ad: "Facebook ad",
  instagram_ad: "Instagram ad",
  google: "Google",
  referral: "Referral",
  phone: "Phone call",
  walk_in: "Walk-in",
  event: "Event",
  other: "Other",
  unknown: "Unknown",
} as const;
export type LeadSource = keyof typeof LEAD_SOURCES;

export const LEAD_STATUSES = { open: "Open", won: "Won", lost: "Lost" } as const;
export type LeadStatus = keyof typeof LEAD_STATUSES;

export const LOST_REASONS = {
  price: "Price",
  no_response: "Stopped replying",
  chose_competitor: "Chose a competitor",
  not_a_fit: "Not a fit",
  timing: "Bad timing",
  other: "Other",
} as const;
export type LostReason = keyof typeof LOST_REASONS;

// Spam Act 2003: commercial messages need express or inferred consent.
export const CONSENT_BASES = {
  none: "No consent recorded",
  express: "Express: they agreed to marketing",
  inferred: "Inferred: existing customer relationship",
} as const;
export type ConsentBasis = keyof typeof CONSENT_BASES;

export const keysOf = <T extends object>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];

export function label(map: Record<string, string>, key: string | null | undefined, fallback = "—"): string {
  return key != null && Object.hasOwn(map, key) ? map[key] : fallback;
}

/** May this contact receive a marketing (commercial) message under the Spam Act? */
export function canMarket(contact: { opted_out: boolean; consent_basis: string | null }): boolean {
  return !contact.opted_out && (contact.consent_basis === "express" || contact.consent_basis === "inferred");
}

export const AU_TIMEZONES = {
  "Australia/Sydney": "Sydney, Melbourne, Canberra, Hobart",
  "Australia/Brisbane": "Brisbane",
  "Australia/Adelaide": "Adelaide",
  "Australia/Darwin": "Darwin",
  "Australia/Perth": "Perth",
} as const;
export type AuTimezone = keyof typeof AU_TIMEZONES;
export const DEFAULT_TZ: AuTimezone = "Australia/Sydney";

export const PERIODS = { "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days", month: "This month" } as const;
export type Period = keyof typeof PERIODS;

/** Offset of `tz` from UTC at `at`, in minutes (e.g. +660 for Sydney in summer). */
function tzOffsetMinutes(tz: string, at: Date): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-AU", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
}

/** Start of the given local calendar day in `tz`, as a UTC instant (day may under/overflow). */
function startOfLocalDay(tz: string, y: number, m: number, d: number): Date {
  const guess = new Date(Date.UTC(y, m, d));
  return new Date(guess.getTime() - tzOffsetMinutes(tz, guess) * 60_000);
}

/**
 * Turns untrusted ?range= and ?tz= values into a safe period. Unknown values
 * fall back to the defaults, so nothing from the URL reaches SQL unchecked.
 */
export function resolvePeriod(range: unknown, tz: unknown, now: Date = new Date()) {
  const period: Period = typeof range === "string" && Object.hasOwn(PERIODS, range) ? (range as Period) : "30d";
  const zone: AuTimezone = typeof tz === "string" && Object.hasOwn(AU_TIMEZONES, tz) ? (tz as AuTimezone) : DEFAULT_TZ;
  const local = new Date(now.getTime() + tzOffsetMinutes(zone, now) * 60_000);
  const [y, m, d] = [local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()];
  const days = { "7d": 7, "30d": 30, "90d": 90 } as const;
  const from = period === "month" ? startOfLocalDay(zone, y, m, 1) : startOfLocalDay(zone, y, m, d - (days[period] - 1));
  return { period, tz: zone, from, to: now };
}
