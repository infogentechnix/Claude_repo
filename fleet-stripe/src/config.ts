import { z } from "zod";

const ConfigSchema = z.object({
  STRIPE_SECRET_KEY: z.string().regex(/^(sk|rk)_(test|live)_/, "must be a Stripe secret or restricted key"),
  STRIPE_WEBHOOK_SECRET: z.string().startsWith("whsec_"),
  APP_URL: z.url(),
  STRIPE_PRICE_WEEKLY_RENT: z.string().startsWith("price_"),
  STRIPE_PRICE_BOND: z.string().startsWith("price_"),
  STRIPE_PRODUCT_EXTRA_CHARGE: z.string().startsWith("prod_"),
  STRIPE_PRODUCT_PASS_THROUGH: z.string().startsWith("prod_"),
  STRIPE_PORTAL_CONFIGURATION: z.string().startsWith("bpc_"),
});

export interface FleetStripeConfig {
  readonly secretKey: string;
  readonly webhookSecret: string;
  readonly appUrl: string;
  readonly weeklyRentPriceId: string;
  readonly bondPriceId: string;
  readonly extraChargeProductId: string;
  readonly passThroughProductId: string;
  readonly portalConfigurationId: string;
  readonly currency: "aud";
}

/** Reads and validates configuration from server environment variables. Fails fast naming the variables, never their values. */
export function loadConfig(env: Record<string, string | undefined> = process.env): FleetStripeConfig {
  const parsed = ConfigSchema.safeParse(env);
  if (!parsed.success) {
    const names = parsed.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(`Stripe configuration is missing or invalid: ${names}`);
  }
  const e = parsed.data;
  return {
    secretKey: e.STRIPE_SECRET_KEY,
    webhookSecret: e.STRIPE_WEBHOOK_SECRET,
    appUrl: e.APP_URL.replace(/\/$/, ""),
    weeklyRentPriceId: e.STRIPE_PRICE_WEEKLY_RENT,
    bondPriceId: e.STRIPE_PRICE_BOND,
    extraChargeProductId: e.STRIPE_PRODUCT_EXTRA_CHARGE,
    passThroughProductId: e.STRIPE_PRODUCT_PASS_THROUGH,
    portalConfigurationId: e.STRIPE_PORTAL_CONFIGURATION,
    currency: "aud",
  };
}
