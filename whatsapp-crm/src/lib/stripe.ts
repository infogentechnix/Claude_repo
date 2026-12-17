import "server-only";
import Stripe from "stripe";
import { env } from "@/lib/env";

// Uses fetch and Web Crypto, which is what Cloudflare Workers provide.
let client: Stripe | null = null;

export function stripe(): Stripe {
  client ??= new Stripe(env().STRIPE_SECRET_KEY, {
    httpClient: Stripe.createFetchHttpClient(),
    maxNetworkRetries: 2,
    appInfo: { name: "whatsapp-crm" },
  });
  return client;
}

export const webCrypto = Stripe.createSubtleCryptoProvider();
