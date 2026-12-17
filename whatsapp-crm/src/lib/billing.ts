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

/** What the app shows, from public.workspace_entitlement. */
export type Entitlement = {
  plan: Plan;
  status: string;
  active: boolean;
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
  const plan = planFromLookupKey(item?.price?.lookup_key);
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
