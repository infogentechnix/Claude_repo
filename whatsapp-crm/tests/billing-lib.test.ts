import { describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import {
  PLANS,
  applyStripeEvent,
  checkoutParams,
  isPaidPlan,
  isPlanLimitError,
  planFromLookupKey,
  subscriptionIdFromEvent,
  subscriptionToSync,
  trialDaysLeft,
} from "../src/lib/billing";

const WS = "283842a7-329b-4d1f-8127-451f3f6fe79b";
const NOW = Date.parse("2026-12-17T00:00:00Z");

function sub(overrides: Partial<Record<string, unknown>> = {}): Stripe.Subscription {
  return {
    id: "sub_123",
    customer: "cus_123",
    status: "active",
    trial_end: null,
    cancel_at_period_end: false,
    metadata: { workspace_id: WS },
    items: { data: [{ price: { lookup_key: "crm_growth_monthly" }, current_period_end: 1_800_000_000 }] },
    ...overrides,
  } as unknown as Stripe.Subscription;
}

const event = (type: string, object: Record<string, unknown>) => ({ id: "evt_1", type, data: { object } }) as unknown as Stripe.Event;

describe("plans", () => {
  it("map lookup keys both ways and reject anything else", () => {
    for (const [plan, info] of Object.entries(PLANS)) expect(planFromLookupKey(info.lookupKey)).toBe(plan);
    expect(planFromLookupKey("crm_free")).toBeNull();
    expect(isPaidPlan("pro")).toBe(true);
    expect(isPaidPlan("trial")).toBe(false);
    expect(isPaidPlan("toString")).toBe(false);
  });

  it("count trial days left, never below zero", () => {
    expect(trialDaysLeft("2026-12-31T00:00:00Z", NOW)).toBe(14);
    expect(trialDaysLeft("2026-12-17T12:00:00Z", NOW)).toBe(1);
    expect(trialDaysLeft("2026-12-01T00:00:00Z", NOW)).toBe(0);
  });

  it("recognise the database's plan-limit error", () => {
    expect(isPlanLimitError({ code: "CR402" })).toBe(true);
    expect(isPlanLimitError({ code: "23505" })).toBe(false);
    expect(isPlanLimitError(null)).toBe(false);
  });
});

describe("checkout", () => {
  const base = { workspaceId: WS, customerId: "cus_1", priceId: "price_1", plan: "growth" as const, origin: "https://crm.example", automaticTax: false, now: NOW };

  it("tags the subscription with the workspace and asks for the ABN and address", () => {
    const p = checkoutParams({ ...base, trialEndsAt: null });
    expect(p).toMatchObject({
      mode: "subscription",
      customer: "cus_1",
      client_reference_id: WS,
      line_items: [{ price: "price_1", quantity: 1 }],
      subscription_data: { metadata: { workspace_id: WS, plan: "growth" } },
      billing_address_collection: "required",
      tax_id_collection: { enabled: true },
      success_url: "https://crm.example/billing?checkout=success",
    });
    expect(p.subscription_data).not.toHaveProperty("trial_end");
  });

  it("keeps the remaining free trial when it's at least two days away", () => {
    const end = "2026-12-27T00:00:00Z";
    expect(checkoutParams({ ...base, trialEndsAt: end }).subscription_data?.trial_end).toBe(Date.parse(end) / 1000);
    expect(checkoutParams({ ...base, trialEndsAt: "2026-12-18T00:00:00Z" }).subscription_data).not.toHaveProperty("trial_end");
  });
});

describe("webhook", () => {
  it("reads a subscription into a database row", () => {
    expect(subscriptionToSync(sub({ status: "trialing", trial_end: 1_790_000_000, customer: { id: "cus_9" } }))).toEqual({
      workspaceId: WS,
      customerId: "cus_9",
      subscriptionId: "sub_123",
      plan: "growth",
      status: "trialing",
      trialEnd: new Date(1_790_000_000_000).toISOString(),
      periodEnd: new Date(1_800_000_000_000).toISOString(),
      cancelAtPeriodEnd: false,
    });
  });

  it("ignores subscriptions that aren't ours", () => {
    expect(subscriptionToSync(sub({ metadata: {} }))).toBeNull();
    expect(subscriptionToSync(sub({ metadata: { workspace_id: "not-a-uuid" } }))).toBeNull();
    expect(subscriptionToSync(sub({ items: { data: [{ price: { lookup_key: "fleet_weekly" } }] } }))).toBeNull();
  });

  it("finds the subscription behind each event type", () => {
    expect(subscriptionIdFromEvent(event("customer.subscription.updated", { id: "sub_A" }))).toBe("sub_A");
    expect(subscriptionIdFromEvent(event("checkout.session.completed", { mode: "subscription", subscription: "sub_B" }))).toBe("sub_B");
    expect(subscriptionIdFromEvent(event("checkout.session.completed", { mode: "payment", subscription: null }))).toBeNull();
    expect(
      subscriptionIdFromEvent(event("invoice.payment_failed", { parent: { subscription_details: { subscription: "sub_C" } } })),
    ).toBe("sub_C");
    expect(subscriptionIdFromEvent(event("invoice.paid", { parent: null }))).toBeNull();
    expect(subscriptionIdFromEvent(event("charge.refunded", { id: "ch_1" }))).toBeNull();
  });

  it("re-reads the subscription from Stripe and stores what Stripe says now", async () => {
    const retrieveSubscription = vi.fn(async () => sub({ status: "past_due" }));
    const sync = vi.fn(async () => undefined);
    // The event itself claims "active"; the fresh read wins.
    expect(await applyStripeEvent({ retrieveSubscription, sync }, event("customer.subscription.updated", { id: "sub_123", status: "active" }))).toBe("synced");
    expect(retrieveSubscription).toHaveBeenCalledWith("sub_123");
    expect(sync).toHaveBeenCalledWith(expect.objectContaining({ status: "past_due", plan: "growth" }));
  });

  it("does nothing for unrelated events or other products", async () => {
    const retrieveSubscription = vi.fn(async () => sub({ metadata: {} }));
    const sync = vi.fn(async () => undefined);
    expect(await applyStripeEvent({ retrieveSubscription, sync }, event("charge.refunded", { id: "ch_1" }))).toBe("ignored");
    expect(await applyStripeEvent({ retrieveSubscription, sync }, event("customer.subscription.updated", { id: "sub_x" }))).toBe("ignored");
    expect(sync).not.toHaveBeenCalled();
  });

  it("lets a failed database write surface, so Stripe retries", async () => {
    const deps = { retrieveSubscription: async () => sub(), sync: async () => Promise.reject(new Error("db down")) };
    await expect(applyStripeEvent(deps, event("customer.subscription.created", { id: "sub_123" }))).rejects.toThrow("db down");
  });
});
