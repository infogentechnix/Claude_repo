import { describe, expect, it, vi } from "vitest";
import { changePlanPrice, swapPortalPrice, type PricingStripe } from "../src/lib/admin-pricing";

function fakeStripe(opts: { current?: { id: string; unit_amount: number } | null; portalProducts?: { product: string; prices: string[] }[] } = {}) {
  const current = opts.current === undefined ? { id: "price_old", unit_amount: 12900 } : opts.current;
  const s = {
    prices: {
      list: vi.fn(async () => ({ data: current ? [{ ...current, product: "prod_growth" }] : [] })),
      create: vi.fn(async () => ({ id: "price_new" })),
      update: vi.fn(async () => ({})),
    },
    billingPortal: {
      configurations: {
        list: vi.fn(async () => ({
          data: [{ id: "bpc_1", features: { subscription_update: { enabled: true, products: opts.portalProducts ?? [
            { product: "prod_starter", prices: ["price_s"] },
            { product: "prod_growth", prices: ["price_old"] },
          ] } } }],
        })),
        update: vi.fn(async () => ({})),
      },
    },
  };
  return s;
}

describe("changePlanPrice", () => {
  it("creates a new price that takes over the lookup key and keeps the plan in metadata", async () => {
    const s = fakeStripe();
    const r = await changePlanPrice(s as unknown as PricingStripe, "growth", 9900, 120_000);
    expect(r).toEqual({ priceId: "price_new", portalUpdated: true });
    expect(s.prices.list).toHaveBeenCalledWith({ lookup_keys: ["crm_growth_monthly"], active: true, limit: 1 });
    expect(s.prices.create).toHaveBeenCalledWith(
      expect.objectContaining({
        product: "prod_growth", currency: "aud", unit_amount: 9900, recurring: { interval: "month" },
        tax_behavior: "inclusive", lookup_key: "crm_growth_monthly", transfer_lookup_key: true, metadata: { plan: "growth" },
      }),
      { idempotencyKey: "crm:price:growth:9900:2" },
    );
  });

  it("retires the old price without touching existing subscriptions", async () => {
    const s = fakeStripe();
    await changePlanPrice(s as unknown as PricingStripe, "growth", 9900);
    expect(s.prices.update).toHaveBeenCalledWith("price_old", { active: false });
  });

  it("offers the new price in the customer portal", async () => {
    const s = fakeStripe();
    await changePlanPrice(s as unknown as PricingStripe, "growth", 9900);
    expect(s.billingPortal.configurations.update).toHaveBeenCalledWith("bpc_1", {
      features: { subscription_update: { products: [
        { product: "prod_starter", prices: ["price_s"] },
        { product: "prod_growth", prices: ["price_new"] },
      ] } },
    });
  });

  it("does nothing when the amount is unchanged", async () => {
    const s = fakeStripe();
    expect(await changePlanPrice(s as unknown as PricingStripe, "growth", 12900)).toEqual({ priceId: "price_old", portalUpdated: false, unchanged: true });
    expect(s.prices.create).not.toHaveBeenCalled();
  });

  it("fails clearly when Stripe has no price for the plan", async () => {
    const s = fakeStripe({ current: null });
    await expect(changePlanPrice(s as unknown as PricingStripe, "pro", 19900)).rejects.toThrow(/No active Stripe price for Pro/);
  });

  it("leaves the portal alone if the product isn't offered there", async () => {
    const s = fakeStripe({ portalProducts: [{ product: "prod_other", prices: ["price_x"] }] });
    expect((await changePlanPrice(s as unknown as PricingStripe, "growth", 9900)).portalUpdated).toBe(false);
    expect(s.billingPortal.configurations.update).not.toHaveBeenCalled();
  });
});

describe("swapPortalPrice", () => {
  it("returns new objects and leaves the input unchanged", () => {
    const input = [{ product: "a", prices: ["p1"] }];
    const out = swapPortalPrice(input, "a", "p2");
    expect(out).toEqual([{ product: "a", prices: ["p2"] }]);
    expect(input).toEqual([{ product: "a", prices: ["p1"] }]);
  });
});
