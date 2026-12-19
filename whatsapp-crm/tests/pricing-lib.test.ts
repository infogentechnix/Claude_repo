import { describe, expect, it } from "vitest";
import type Stripe from "stripe";
import { DEFAULT_PRICES, formatAud, parseAudToCents, planFromPrice, pricesFromRows, subscriptionToSync } from "../src/lib/billing";

const WS = "283842a7-329b-4d1f-8127-451f3f6fe79b";

describe("planFromPrice", () => {
  it("uses the lookup key first, then the plan in the price metadata", () => {
    expect(planFromPrice({ lookup_key: "crm_pro_monthly", metadata: { plan: "starter" } })).toBe("pro");
    expect(planFromPrice({ lookup_key: null, metadata: { plan: "growth" } })).toBe("growth");
    expect(planFromPrice({ lookup_key: null, metadata: { plan: "gold" } })).toBeNull();
    expect(planFromPrice({ lookup_key: "fleet_weekly", metadata: {} })).toBeNull();
    expect(planFromPrice(null)).toBeNull();
  });

  it("keeps syncing a subscription on an old price after the lookup key moved", () => {
    const sub = {
      id: "sub_1", customer: "cus_1", status: "active", trial_end: null, cancel_at_period_end: false,
      metadata: { workspace_id: WS },
      items: { data: [{ price: { lookup_key: null, metadata: { plan: "starter" } }, current_period_end: 1_800_000_000 }] },
    } as unknown as Stripe.Subscription;
    expect(subscriptionToSync(sub)?.plan).toBe("starter");
  });
});

describe("prices", () => {
  it("fall back to the defaults for missing or bad rows", () => {
    expect(pricesFromRows(null)).toEqual(DEFAULT_PRICES);
    expect(pricesFromRows([{ plan: "growth", amount_cents: 9950 }, { plan: "gold", amount_cents: 1 }, { plan: "pro", amount_cents: 0 }])).toEqual({
      ...DEFAULT_PRICES,
      growth: 99.5,
    });
  });

  it("format as Australian dollars", () => {
    expect(formatAud(49)).toBe("A$49");
    expect(formatAud(99.5)).toBe("A$99.50");
  });

  it("parse what the admin types into cents, within limits", () => {
    expect(parseAudToCents("129")).toBe(12900);
    expect(parseAudToCents(" A$99.5 ")).toBe(9950);
    expect(parseAudToCents("$1.05")).toBe(105);
    expect(parseAudToCents("0.99")).toBeNull();
    expect(parseAudToCents("10001")).toBeNull();
    expect(parseAudToCents("12.345")).toBeNull();
    expect(parseAudToCents("-5")).toBeNull();
    expect(parseAudToCents("abc")).toBeNull();
    expect(parseAudToCents(42)).toBeNull();
  });
});
