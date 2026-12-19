// Changing a plan's monthly price from the admin page. Stripe prices can't be
// edited, so a new price is created and the plan's lookup key moves to it:
// Checkout finds prices by lookup key, so new sign-ups pay the new amount,
// while every existing subscription stays on the price it was sold (its plan
// is still known from the price's metadata.plan; see planFromPrice).
//
// Written against a small Stripe-shaped interface so it can be tested without
// the network.
import { PLANS, type PaidPlan } from "@/lib/billing";

type Price = { id: string; product: string | { id: string }; unit_amount: number | null };
type PortalConfig = {
  id: string;
  features?: { subscription_update?: { enabled?: boolean; products?: { product: string; prices: string[] }[] | null } };
};

export type PricingStripe = {
  prices: {
    list(p: { lookup_keys: string[]; active: boolean; limit: number }): Promise<{ data: Price[] }>;
    create(
      p: {
        product: string;
        currency: "aud";
        unit_amount: number;
        recurring: { interval: "month" };
        tax_behavior: "inclusive";
        lookup_key: string;
        transfer_lookup_key: true;
        metadata: { plan: PaidPlan };
        nickname: string;
      },
      o: { idempotencyKey: string },
    ): Promise<{ id: string }>;
    update(id: string, p: { active: false }): Promise<unknown>;
  };
  billingPortal: {
    configurations: {
      list(p: { is_default: true; limit: number }): Promise<{ data: PortalConfig[] }>;
      update(id: string, p: { features: { subscription_update: { products: { product: string; prices: string[] }[] } } }): Promise<unknown>;
    };
  };
};

export type PriceChange = { priceId: string; portalUpdated: boolean; unchanged?: boolean };

const productId = (p: Price["product"]) => (typeof p === "string" ? p : p.id);

/** The portal's plan-switch list, with this product's old price swapped for the new one. */
export function swapPortalPrice(
  products: readonly { product: string; prices: string[] }[],
  product: string,
  newPrice: string,
): { product: string; prices: string[] }[] {
  return products.map((p) => (p.product === product ? { product: p.product, prices: [newPrice] } : { product: p.product, prices: [...p.prices] }));
}

export async function changePlanPrice(stripe: PricingStripe, plan: PaidPlan, amountCents: number, now = Date.now()): Promise<PriceChange> {
  const { lookupKey, name } = PLANS[plan];
  const current = (await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 })).data[0];
  if (!current) throw new Error(`No active Stripe price for ${name}.`);
  if (current.unit_amount === amountCents) return { priceId: current.id, portalUpdated: false, unchanged: true };
  const product = productId(current.product);

  const created = await stripe.prices.create(
    {
      product,
      currency: "aud",
      unit_amount: amountCents,
      recurring: { interval: "month" },
      tax_behavior: "inclusive",
      lookup_key: lookupKey,
      transfer_lookup_key: true,
      metadata: { plan },
      nickname: `${name} monthly`,
    },
    // A double click within the same minute creates one price, not two.
    { idempotencyKey: `crm:price:${plan}:${amountCents}:${Math.floor(now / 60_000)}` },
  );

  // The old price stops being offered; subscriptions already on it carry on.
  await stripe.prices.update(current.id, { active: false });

  // Customers switching plans in the portal should see the new price.
  let portalUpdated = false;
  const config = (await stripe.billingPortal.configurations.list({ is_default: true, limit: 1 })).data[0];
  const products = config?.features?.subscription_update?.products;
  if (config && products?.some((p) => p.product === product)) {
    await stripe.billingPortal.configurations.update(config.id, {
      features: { subscription_update: { products: swapPortalPrice(products, product, created.id) } },
    });
    portalUpdated = true;
  }
  return { priceId: created.id, portalUpdated };
}
