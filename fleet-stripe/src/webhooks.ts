import Stripe from "stripe";
import type { StripeApi } from "./client.js";
import { chargeStatusFromInvoice } from "./charges.js";
import { updateWithRetry, type FleetStore, type Rental, type RentalStatus } from "./store.js";

/** Events to subscribe to on the webhook endpoint. */
export const WEBHOOK_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.finalized",
  "invoice.paid",
  "invoice.payment_failed",
  "invoice.updated",
  "invoice.voided",
  "invoice.marked_uncollectible",
] as const;

/** The record an event refers to is not saved yet (e.g. the webhook beat our own save). Stripe will retry. */
export class RetryLaterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetryLaterError";
  }
}

export interface WebhookDeps {
  readonly stripe: StripeApi;
  readonly store: FleetStore;
  /** Verifies the signature on the raw body. Pass `stripeClient.webhooks.constructEventAsync`. */
  readonly constructEvent: (payload: string, header: string, secret: string) => Promise<Stripe.Event>;
  readonly webhookSecret: string;
  readonly log?: (message: string) => void;
}

export type WebhookOutcome = "processed" | "duplicate" | "ignored";

const FINAL_CHARGE = new Set(["paid", "void", "uncollectible"]);

function idOf(value: string | { id: string } | null | undefined): string | undefined {
  if (!value) return undefined;
  return typeof value === "string" ? value : value.id;
}

export function rentalStatusFromSubscription(status: Stripe.Subscription.Status): RentalStatus {
  switch (status) {
    case "active":
    case "trialing":
      return "active";
    case "past_due":
    case "unpaid":
      return "past_due";
    case "canceled":
    case "incomplete_expired":
      return "ended";
    default:
      return "pending_payment"; // incomplete, paused
  }
}

async function saveRental(store: FleetStore, rentalId: string, change: (r: Rental) => Rental | undefined) {
  return updateWithRetry(() => store.getRental(rentalId), (r) => store.saveRental(r), change);
}

async function onCheckoutSession(deps: WebhookDeps, sessionId: string): Promise<WebhookOutcome> {
  const session = await deps.stripe.checkout.sessions.retrieve(sessionId);
  const rentalId = session.client_reference_id;
  if (!rentalId || session.mode !== "subscription") return "ignored";

  const rental = await deps.store.getRental(rentalId);
  if (!rental) throw new RetryLaterError(`Rental ${rentalId} for session ${session.id} not found yet`);
  if (!rental.checkoutSessionId) throw new RetryLaterError(`Rental ${rentalId} has not stored its session yet`);
  if (rental.checkoutSessionId !== session.id) {
    deps.log?.(`Ignoring session ${session.id}: rental ${rentalId} expects ${rental.checkoutSessionId}`);
    return "ignored";
  }
  if (session.currency !== "aud" || (rental.checkoutAmountTotal !== undefined && session.amount_total !== rental.checkoutAmountTotal)) {
    deps.log?.(`Ignoring session ${session.id}: amount or currency does not match rental ${rentalId}`);
    return "ignored";
  }
  if (session.status !== "complete") return "ignored";

  const subscriptionId = idOf(session.subscription);
  if (!subscriptionId) return "ignored";
  const subscription = await deps.stripe.subscriptions.retrieve(subscriptionId);
  const firstInvoiceId = idOf(subscription.latest_invoice);
  const firstInvoice = firstInvoiceId ? await deps.stripe.invoices.retrieve(firstInvoiceId) : undefined;

  await saveRental(deps.store, rentalId, (current) => ({
    ...current,
    subscriptionId,
    subscriptionStatus: subscription.status,
    status: rentalStatusFromSubscription(subscription.status),
    ...(firstInvoiceId && !current.firstInvoiceId ? { firstInvoiceId } : {}),
    bondPaid: current.bondPaid || firstInvoice?.status === "paid",
  }));
  return "processed";
}

async function onSubscription(deps: WebhookDeps, subscriptionId: string): Promise<WebhookOutcome> {
  const subscription = await deps.stripe.subscriptions.retrieve(subscriptionId);
  const rentalId = subscription.metadata?.rental_id;
  const rental =
    (await deps.store.findRentalBySubscription(subscription.id)) ?? (rentalId ? await deps.store.getRental(rentalId) : undefined);
  if (!rental) {
    if (rentalId) throw new RetryLaterError(`Rental ${rentalId} for subscription ${subscription.id} not found yet`);
    return "ignored"; // not one of ours
  }
  if (rental.subscriptionId && rental.subscriptionId !== subscription.id) {
    deps.log?.(`Ignoring subscription ${subscription.id}: rental ${rental.id} has ${rental.subscriptionId}`);
    return "ignored";
  }
  await saveRental(deps.store, rental.id, (current) => ({
    ...current,
    subscriptionId: subscription.id,
    subscriptionStatus: subscription.status,
    // Checkout not finished yet (e.g. created event arrives first): keep checkout_open until it is.
    status: current.status === "checkout_open" && subscription.status === "incomplete" ? current.status : rentalStatusFromSubscription(subscription.status),
  }));
  return "processed";
}

async function onInvoice(deps: WebhookDeps, invoiceId: string): Promise<WebhookOutcome> {
  const invoice = await deps.stripe.invoices.retrieve(invoiceId);

  const chargeId = invoice.metadata?.charge_id;
  if (chargeId) {
    const charge = await deps.store.getCharge(chargeId);
    if (!charge) throw new RetryLaterError(`Charge ${chargeId} for invoice ${invoice.id} not found yet`);
    if (!charge.invoiceId) throw new RetryLaterError(`Charge ${chargeId} has not stored its invoice yet`);
    if (charge.invoiceId !== invoice.id) {
      deps.log?.(`Ignoring invoice ${invoice.id}: charge ${chargeId} has ${charge.invoiceId}`);
      return "ignored";
    }
    if (invoice.status !== "draft" && invoice.total !== charge.amountCents) {
      deps.log?.(`Ignoring invoice ${invoice.id}: total ${invoice.total} does not match charge ${chargeId}`);
      return "ignored";
    }
    const status = chargeStatusFromInvoice(invoice);
    await updateWithRetry(
      () => deps.store.getCharge(chargeId),
      (c) => deps.store.saveCharge(c),
      // Final statuses (paid, void, uncollectible) never move back.
      (current) => (FINAL_CHARGE.has(current.status) || current.status === status ? undefined : { ...current, status }),
    );
    return "processed";
  }

  const subscriptionId = idOf(invoice.parent?.subscription_details?.subscription);
  if (!subscriptionId) return "ignored";
  const rental = await deps.store.findRentalBySubscription(subscriptionId);
  if (!rental) {
    const rentalId = invoice.parent?.subscription_details?.metadata?.rental_id;
    if (rentalId) throw new RetryLaterError(`Rental ${rentalId} has not stored subscription ${subscriptionId} yet`);
    return "ignored";
  }
  await saveRental(deps.store, rental.id, (current) => {
    const isFirst = current.firstInvoiceId === invoice.id || !current.firstInvoiceId;
    return {
      ...current,
      ...(current.firstInvoiceId ? {} : { firstInvoiceId: invoice.id }),
      bondPaid: current.bondPaid || (isFirst && invoice.status === "paid"),
      latestInvoicePaymentFailed: invoice.status === "open" && invoice.attempt_count > 0,
    };
  });
  return "processed";
}

/** Applies one verified event. Each handler re-reads the object from Stripe instead of trusting the payload. */
export async function applyEvent(deps: WebhookDeps, event: Stripe.Event): Promise<WebhookOutcome> {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
    case "checkout.session.async_payment_failed":
      return onCheckoutSession(deps, event.data.object.id);
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return onSubscription(deps, event.data.object.id);
    case "invoice.finalized":
    case "invoice.paid":
    case "invoice.payment_failed":
    case "invoice.updated":
    case "invoice.voided":
    case "invoice.marked_uncollectible": {
      const id = event.data.object.id;
      return id ? onInvoice(deps, id) : "ignored";
    }
    default:
      return "ignored";
  }
}

/**
 * Web-standard webhook endpoint (Next.js route handlers, Cloudflare Workers, Hono...).
 * Verifies the signature on the raw body, applies each event once, and returns 500 when the
 * record is not ready so Stripe retries later.
 */
export async function handleWebhookRequest(deps: WebhookDeps, request: Request): Promise<Response> {
  const signature = request.headers.get("stripe-signature");
  if (!signature) return new Response("Missing signature", { status: 400 });
  const payload = await request.text();

  let event: Stripe.Event;
  try {
    event = await deps.constructEvent(payload, signature, deps.webhookSecret);
  } catch {
    return new Response("Invalid signature", { status: 400 });
  }

  try {
    let outcome: WebhookOutcome = "ignored";
    const applied = await deps.store.processEventOnce(event.id, async () => {
      outcome = await applyEvent(deps, event);
    });
    return Response.json({ received: true, outcome: applied ? outcome : "duplicate" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    deps.log?.(`Webhook ${event.id} (${event.type}) not applied: ${message}`);
    return new Response("Not applied; retry later", { status: 500 });
  }
}
