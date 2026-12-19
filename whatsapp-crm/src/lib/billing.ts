// Subscription plans and the Stripe logic that doesn't need a network call, so
// it can be tested with a fake Stripe. Limits must match private.plan_limits in
// supabase/migrations/0008_billing.sql.
import type Stripe from "stripe";

export type PaidPlan = "starter" | "growth" | "pro";
export type Plan = PaidPlan | "trial";

export type PlanInfo = {
  name: string;
  /** Monthly price in Australian dollars, GST included. */
  priceAud: number;
  /** The Stripe price's lookup_key, so no price ids are hard-coded. */
  lookupKey: string;
  seats: number;
  leadLinks: number | null;
  blurb: string;
};

export const PLANS: Record<PaidPlan, PlanInfo> = {
  starter: { name: "Starter", priceAud: 49, lookupKey: "crm_starter_monthly", seats: 2, leadLinks: 3, blurb: "A sole trader or small shop" },
  growth: { name: "Growth", priceAud: 129, lookupKey: "crm_growth_monthly", seats: 5, leadLinks: 20, blurb: "A growing team running campaigns" },
  pro: { name: "Pro", priceAud: 299, lookupKey: "crm_pro_monthly", seats: 15, leadLinks: null, blurb: "Busy teams and several locations" },
};

export const TRIAL_DAYS = 14;

export const isPaidPlan = (v: unknown): v is PaidPlan => typeof v === "string" && Object.hasOwn(PLANS, v);

export function planFromLookupKey(key: string | null | undefined): PaidPlan | null {
  const hit = (Object.keys(PLANS) as PaidPlan[]).find((p) => PLANS[p].lookupKey === key);
  return hit ?? null;
}

type PriceLike = { lookup_key?: string | null; metadata?: Record<string, string> | null };

/**
 * The plan a Stripe price sells. When the admin changes a price, the lookup key
 * moves to the new price, so subscriptions on the old price are matched by the
 * plan stored in the price's metadata instead.
 */
export function planFromPrice(price: PriceLike | null | undefined): PaidPlan | null {
  if (!price) return null;
  const byKey = planFromLookupKey(price.lookup_key);
  if (byKey) return byKey;
  const meta = price.metadata?.plan;
  return isPaidPlan(meta) ? meta : null;
}

/** Monthly prices in dollars, as the site shows them to new sign-ups. */
export type PlanPrices = Record<PaidPlan, number>;

export const DEFAULT_PRICES: PlanPrices = {
  starter: PLANS.starter.priceAud,
  growth: PLANS.growth.priceAud,
  pro: PLANS.pro.priceAud,
};

/** Rows from public.plan_prices, with the defaults for anything missing or odd. */
export function pricesFromRows(rows: readonly { plan: string; amount_cents: number }[] | null | undefined): PlanPrices {
  const out = { ...DEFAULT_PRICES };
  for (const r of rows ?? []) {
    if (isPaidPlan(r.plan) && Number.isInteger(r.amount_cents) && r.amount_cents > 0) out[r.plan] = r.amount_cents / 100;
  }
  return out;
}

/** 49 → "A$49", 49.5 → "A$49.50". */
export function formatAud(dollars: number): string {
  return Number.isInteger(dollars) ? `A$${dollars}` : `A$${dollars.toFixed(2)}`;
}

export const MIN_PRICE_CENTS = 100;
export const MAX_PRICE_CENTS = 1_000_000;

/** Parses what the admin typed ("129", "A$99.50") into cents, or null. */
export function parseAudToCents(input: unknown): number | null {
  if (typeof input !== "string") return null;
  const m = /^\s*(?:A?\$)?\s*(\d{1,5})(?:\.(\d{1,2}))?\s*$/i.exec(input);
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return cents >= MIN_PRICE_CENTS && cents <= MAX_PRICE_CENTS ? cents : null;
}

/** What the app shows, from public.workspace_entitlement. */
export type Entitlement = {
  plan: Plan;
  status: string;
  active: boolean;
  /** A free plan given by the ReplyBay admin. */
  complimentary?: boolean;
  complimentary_until?: string | null;
  trial_ends_at: string;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  has_subscription: boolean;
  seat_limit: number | null;
  link_limit: number | null;
  seats_used: number;
  links_used: number;
};

/** Whole days left in the trial, never negative. */
export function trialDaysLeft(trialEndsAt: string, now = Date.now()): number {
  return Math.max(0, Math.ceil((new Date(trialEndsAt).getTime() - now) / 86_400_000));
}

/** Postgres raises CR402 when a plan doesn't allow something. */
export const isPlanLimitError = (e: { code?: string } | null | undefined) => e?.code === "CR402";

// ---------------------------------------------------------------- Checkout

// Stripe needs a trial end at least 48 hours away; shorter remainders are dropped.
const MIN_TRIAL_MS = 49 * 60 * 60 * 1000;

export function checkoutParams(input: {
  workspaceId: string;
  customerId: string;
  priceId: string;
  plan: PaidPlan;
  origin: string;
  trialEndsAt: string | null;
  automaticTax: boolean;
  now?: number;
}): Stripe.Checkout.SessionCreateParams {
  const now = input.now ?? Date.now();
  const trialEnd = input.trialEndsAt ? new Date(input.trialEndsAt).getTime() : 0;
  const keepTrial = trialEnd - now >= MIN_TRIAL_MS;
  return {
    mode: "subscription",
    customer: input.customerId,
    client_reference_id: input.workspaceId,
    line_items: [{ price: input.priceId, quantity: 1 }],
    subscription_data: {
      metadata: { workspace_id: input.workspaceId, plan: input.plan },
      // Paying during the free trial keeps the days left; the card is charged when it ends.
      ...(keepTrial ? { trial_end: Math.floor(trialEnd / 1000) } : {}),
    },
    metadata: { workspace_id: input.workspaceId },
    // Australian businesses need their ABN and address on a tax invoice.
    billing_address_collection: "required",
    tax_id_collection: { enabled: true },
    customer_update: { address: "auto", name: "auto" },
    automatic_tax: { enabled: input.automaticTax },
    allow_promotion_codes: true,
    success_url: `${input.origin}/billing?checkout=success`,
    cancel_url: `${input.origin}/billing?checkout=cancelled`,
  };
}

// ---------------------------------------------------------------- Webhook

/** The subscription as the database stores it (public.billing_sync). */
export type BillingSync = {
  workspaceId: string;
  customerId: string;
  subscriptionId: string;
  plan: PaidPlan;
  status: Stripe.Subscription.Status;
  trialEnd: string | null;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
};

const iso = (unix: number | null | undefined) => (unix ? new Date(unix * 1000).toISOString() : null);
const idOf = (v: string | { id: string } | null | undefined) => (typeof v === "string" ? v : (v?.id ?? null));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Turns a Stripe subscription into a database row, or null if it isn't one of ours. */
export function subscriptionToSync(sub: Stripe.Subscription): BillingSync | null {
  const workspaceId = sub.metadata?.workspace_id;
  if (!workspaceId || !UUID.test(workspaceId)) return null;
  const item = sub.items?.data?.[0];
  const plan = planFromPrice(item?.price);
  const customerId = idOf(sub.customer);
  if (!plan || !customerId) return null;
  return {
    workspaceId,
    customerId,
    subscriptionId: sub.id,
    plan,
    status: sub.status,
    trialEnd: iso(sub.trial_end),
    periodEnd: iso(item?.current_period_end),
    cancelAtPeriodEnd: sub.cancel_at_period_end,
  };
}

/** The subscription an event is about, if any. */
export function subscriptionIdFromEvent(event: Stripe.Event): string | null {
  const obj = event.data.object as unknown as Record<string, unknown>;
  switch (event.type) {
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
    case "customer.subscription.paused":
    case "customer.subscription.resumed":
    case "customer.subscription.trial_will_end":
      return (obj.id as string) ?? null;
    case "checkout.session.completed":
      return obj.mode === "subscription" ? idOf(obj.subscription as string | { id: string } | null) : null;
    case "invoice.paid":
    case "invoice.payment_failed": {
      const parent = obj.parent as { subscription_details?: { subscription?: string | { id: string } } } | null;
      return idOf(parent?.subscription_details?.subscription ?? null);
    }
    default:
      return null;
  }
}

export type WebhookDeps = {
  retrieveSubscription(id: string): Promise<Stripe.Subscription>;
  sync(row: BillingSync): Promise<void>;
};

/**
 * Applies one event. It always re-reads the subscription from Stripe, so events
 * arriving late or out of order can't leave an old state behind, and applying
 * the same event twice is harmless.
 */
export async function applyStripeEvent(deps: WebhookDeps, event: Stripe.Event): Promise<"synced" | "ignored"> {
  const subscriptionId = subscriptionIdFromEvent(event);
  if (!subscriptionId) return "ignored";
  const row = subscriptionToSync(await deps.retrieveSubscription(subscriptionId));
  if (!row) return "ignored";
  await deps.sync(row);
  return "synced";
}
