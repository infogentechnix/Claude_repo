import Stripe from "stripe";
import type { FleetStripeConfig } from "./config.js";

/**
 * The part of the Stripe SDK this module uses. Services take this instead of the whole client,
 * so tests can pass a fake and the real app can pass its own Stripe instance.
 */
export interface StripeApi {
  customers: Pick<Stripe["customers"], "create">;
  checkout: { sessions: Pick<Stripe["checkout"]["sessions"], "create" | "retrieve"> };
  subscriptions: Pick<Stripe["subscriptions"], "retrieve">;
  invoices: Pick<Stripe["invoices"], "create" | "retrieve" | "finalizeInvoice" | "pay" | "listLineItems">;
  invoiceItems: Pick<Stripe["invoiceItems"], "create">;
  creditNotes: Pick<Stripe["creditNotes"], "create">;
  billingPortal: { sessions: Pick<Stripe["billingPortal"]["sessions"], "create"> };
}

/** Creates the Stripe client from server config. The SDK pins its own API version. */
export function createStripeClient(config: Pick<FleetStripeConfig, "secretKey">): Stripe {
  return new Stripe(config.secretKey, {
    maxNetworkRetries: 2,
    appInfo: { name: "fleet-manager", version: "0.1.0" },
  });
}

/** Stable idempotency key for one business operation. Never include timestamps or random values. */
export function idempotencyKey(...parts: Array<string | number>): string {
  return ["fleet", ...parts].join(":");
}
