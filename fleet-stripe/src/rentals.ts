import type Stripe from "stripe";
import { idempotencyKey, type StripeApi } from "./client.js";
import type { FleetStripeConfig } from "./config.js";
import type { BondRefund, Driver, FleetStore, Rental } from "./store.js";

export interface Deps {
  readonly stripe: StripeApi;
  readonly store: FleetStore;
  readonly config: FleetStripeConfig;
}

export class FleetError extends Error {
  constructor(
    message: string,
    readonly code: "not_found" | "invalid_state" | "invalid_amount",
  ) {
    super(message);
    this.name = "FleetError";
  }
}

async function requireRental(store: FleetStore, rentalId: string): Promise<Rental> {
  const rental = await store.getRental(rentalId);
  if (!rental) throw new FleetError(`Rental ${rentalId} not found`, "not_found");
  return rental;
}

async function requireDriver(store: FleetStore, driverId: string): Promise<Driver> {
  const driver = await store.getDriver(driverId);
  if (!driver) throw new FleetError(`Driver ${driverId} not found`, "not_found");
  return driver;
}

/** Creates the driver's Stripe customer once, keyed by driver id, and stores its id straight away. */
export async function ensureCustomer({ stripe, store }: Pick<Deps, "stripe" | "store">, driverId: string): Promise<Driver> {
  const driver = await requireDriver(store, driverId);
  if (driver.stripeCustomerId) return driver;
  const customer = await stripe.customers.create(
    {
      name: driver.name,
      email: driver.email,
      ...(driver.phone ? { phone: driver.phone } : {}),
      preferred_locales: ["en-AU"],
      metadata: { driver_id: driver.id },
    },
    { idempotencyKey: idempotencyKey("customer", driver.id) },
  );
  return store.saveDriver({ ...driver, stripeCustomerId: customer.id });
}

export interface CheckoutLink {
  readonly status: "open" | "complete";
  /** Present when status is "open": send the driver's browser here with an HTTP redirect. */
  readonly url?: string;
}

/**
 * Starts (or resumes) hosted Checkout for a rental: the driver saves a card or BECS bank account,
 * pays the bond and first week's rent, and the weekly subscription begins.
 * The caller must already have checked that the signed-in operator owns this rental.
 */
export async function startRentalCheckout(deps: Deps, rentalId: string): Promise<CheckoutLink> {
  const { stripe, store, config } = deps;
  let rental = await requireRental(store, rentalId);
  if (rental.status !== "draft" && rental.status !== "checkout_open") {
    throw new FleetError(`Rental ${rentalId} is ${rental.status}; Checkout is only for new rentals`, "invalid_state");
  }

  if (rental.checkoutSessionId) {
    const existing = await stripe.checkout.sessions.retrieve(rental.checkoutSessionId);
    if (existing.status === "open" && existing.url) return { status: "open", url: existing.url };
    if (existing.status === "complete") return { status: "complete" };
    // Expired: fall through and start a new attempt with a new idempotency key.
  }

  const driver = await ensureCustomer(deps, rental.driverId);
  const customerId = driver.stripeCustomerId as string;

  // Record the attempt before calling Stripe, so a retry after a crash reuses the same key and parameters.
  const attempt = rental.checkoutSessionId ? rental.checkoutAttempt + 1 : Math.max(rental.checkoutAttempt, 1);
  if (attempt !== rental.checkoutAttempt) {
    rental = await store.saveRental({ ...rental, checkoutAttempt: attempt });
  }

  const params: Stripe.Checkout.SessionCreateParams = {
    mode: "subscription",
    ui_mode: "hosted_page",
    customer: customerId,
    client_reference_id: rental.id,
    line_items: [
      { price: config.weeklyRentPriceId, quantity: 1 },
      { price: config.bondPriceId, quantity: 1 },
    ],
    payment_method_collection: "always",
    automatic_tax: { enabled: true },
    billing_address_collection: "required",
    customer_update: { address: "auto", name: "auto" },
    tax_id_collection: { enabled: true },
    metadata: { rental_id: rental.id },
    subscription_data: {
      metadata: { rental_id: rental.id, driver_id: rental.driverId, car_id: rental.carId },
    },
    success_url: `${config.appUrl}/rentals/${encodeURIComponent(rental.id)}/payment?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${config.appUrl}/rentals/${encodeURIComponent(rental.id)}/payment?cancelled=1`,
  };
  const session = await stripe.checkout.sessions.create(params, {
    idempotencyKey: idempotencyKey("checkout", rental.id, attempt),
  });

  await store.saveRental({
    ...rental,
    status: "checkout_open",
    checkoutSessionId: session.id,
    ...(session.amount_total !== null ? { checkoutAmountTotal: session.amount_total } : {}),
  });
  if (!session.url) throw new Error(`Checkout Session ${session.id} has no URL`);
  return { status: "open", url: session.url };
}

/**
 * Short-lived link to Stripe's customer portal, where the driver updates their card or bank
 * account and downloads invoices. Redirect the signed-in driver to it immediately.
 */
export async function createPortalLink(deps: Deps, driverId: string, returnPath = "/account"): Promise<string> {
  const driver = await requireDriver(deps.store, driverId);
  if (!driver.stripeCustomerId) throw new FleetError(`Driver ${driverId} has no Stripe customer yet`, "invalid_state");
  const session = await deps.stripe.billingPortal.sessions.create({
    customer: driver.stripeCustomerId,
    configuration: deps.config.portalConfigurationId,
    return_url: `${deps.config.appUrl}${returnPath}`,
  });
  return session.url;
}

export interface BondRefundRequest {
  /** Stable id for this refund, created by the app before calling (e.g. a database row id). */
  readonly refundId: string;
  readonly rentalId: string;
  readonly amountCents: number;
  readonly reason: string;
}

/** Bond amount in cents, read from the bond line of the rental's first invoice. */
async function findBondLine(deps: Deps, invoiceId: string): Promise<Stripe.InvoiceLineItem> {
  const lines = await deps.stripe.invoices.listLineItems(invoiceId, { limit: 100 });
  const line = lines.data.find((l) => {
    const price = l.pricing?.price_details?.price;
    return (typeof price === "string" ? price : price?.id) === deps.config.bondPriceId;
  });
  if (!line) throw new FleetError(`Invoice ${invoiceId} has no bond line`, "invalid_state");
  return line;
}

/**
 * Refunds all or part of the bond with a credit note against the first invoice, so the refund
 * shows on the driver's invoice history and in Stripe's reports. Safe to call again with the same refundId.
 */
export async function refundBond(deps: Deps, request: BondRefundRequest): Promise<BondRefund> {
  const { stripe, store } = deps;
  if (!Number.isInteger(request.amountCents) || request.amountCents <= 0) {
    throw new FleetError("Refund amount must be a positive whole number of cents", "invalid_amount");
  }

  const existing = await store.getBondRefund(request.refundId);
  if (existing?.status === "issued") return existing;
  if (existing && (existing.rentalId !== request.rentalId || existing.amountCents !== request.amountCents)) {
    throw new FleetError(`Refund ${request.refundId} was started with different details`, "invalid_state");
  }

  const rental = await requireRental(store, request.rentalId);
  if (!rental.firstInvoiceId || !rental.bondPaid) {
    throw new FleetError(`Rental ${rental.id} has no paid bond to refund`, "invalid_state");
  }
  const bondLine = await findBondLine(deps, rental.firstInvoiceId);
  // A pending refund is not yet counted in bondRefundedCents, so this check also holds on a retry.
  if (rental.bondRefundedCents + request.amountCents > bondLine.amount) {
    throw new FleetError(
      `Refund of ${request.amountCents} cents exceeds the remaining bond of ${bondLine.amount - rental.bondRefundedCents} cents`,
      "invalid_amount",
    );
  }

  const pending =
    existing ??
    (await store.saveBondRefund({
      id: request.refundId,
      version: 0,
      rentalId: rental.id,
      amountCents: request.amountCents,
      reason: request.reason,
      status: "pending",
    }));

  const creditNote = await stripe.creditNotes.create(
    {
      invoice: rental.firstInvoiceId,
      lines: [{ type: "invoice_line_item", invoice_line_item: bondLine.id, amount: pending.amountCents }],
      refund_amount: pending.amountCents,
      memo: `Bond refund: ${pending.reason}`.slice(0, 500),
      metadata: { rental_id: rental.id, bond_refund_id: pending.id },
    },
    { idempotencyKey: idempotencyKey("bond-refund", pending.id) },
  );

  // Marks the refund issued and adds it to the rental's refunded total in one transaction.
  return store.markBondRefundIssued(pending.id, creditNote.id);
}
