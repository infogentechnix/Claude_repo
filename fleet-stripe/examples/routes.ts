/**
 * How the main app wires fleet-stripe into HTTP routes. Web-standard Request/Response, so the
 * same handlers work as Next.js App Router route handlers (export them as POST/GET from
 * app/api/.../route.ts) or on Cloudflare Workers.
 *
 * `requireOperator` and `requireDriverSession` are placeholders for the app's own sign-in:
 * every route must check that the signed-in user owns the rental or driver it acts on.
 */
import {
  MemoryStore,
  billExtraCharge,
  createPortalLink,
  createStripeClient,
  handleWebhookRequest,
  loadConfig,
  startRentalCheckout,
  type FleetStore,
} from "../src/index.js";

const config = loadConfig();
const stripe = createStripeClient(config);
const store: FleetStore = new MemoryStore(); // replace with the app's database-backed store
const deps = { stripe, store, config };

declare function requireOperator(request: Request, rentalId: string): Promise<void>;
declare function requireDriverSession(request: Request): Promise<{ driverId: string }>;

/** POST /api/rentals/:id/checkout: the operator sends the driver to Checkout (303 redirect). */
export async function startCheckout(request: Request, rentalId: string): Promise<Response> {
  await requireOperator(request, rentalId);
  const link = await startRentalCheckout(deps, rentalId);
  if (link.status === "complete" || !link.url) return Response.redirect(`${config.appUrl}/rentals/${rentalId}`, 303);
  return Response.redirect(link.url, 303);
}

/** POST /api/charges/:id/bill: bill a recorded toll, fine or damage charge. */
export async function billCharge(request: Request, rentalId: string, chargeId: string): Promise<Response> {
  await requireOperator(request, rentalId);
  const charge = await billExtraCharge(deps, chargeId);
  return Response.json({ id: charge.id, status: charge.status });
}

/** POST /api/billing/portal: the signed-in driver manages their card or bank account. */
export async function openPortal(request: Request): Promise<Response> {
  const { driverId } = await requireDriverSession(request);
  return Response.redirect(await createPortalLink(deps, driverId), 303);
}

/** POST /api/stripe/webhook: no sign-in; trust comes from the Stripe signature. */
export async function stripeWebhook(request: Request): Promise<Response> {
  return handleWebhookRequest(
    {
      stripe,
      store,
      webhookSecret: config.webhookSecret,
      constructEvent: (payload, header, secret) => stripe.webhooks.constructEventAsync(payload, header, secret),
      log: (message) => console.warn(`[stripe] ${message}`),
    },
    request,
  );
}
