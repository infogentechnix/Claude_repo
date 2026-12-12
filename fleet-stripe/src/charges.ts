import Stripe from "stripe";
import { idempotencyKey } from "./client.js";
import { FleetError, type Deps } from "./rentals.js";
import { updateWithRetry, type ChargeStatus, type ExtraCharge } from "./store.js";

const FINAL_STATUSES: ReadonlySet<ChargeStatus> = new Set(["paid", "void", "uncollectible"]);

/** Maps a fresh Stripe invoice to the charge's status. */
export function chargeStatusFromInvoice(invoice: Stripe.Invoice): ChargeStatus {
  switch (invoice.status) {
    case "paid":
      return "paid";
    case "void":
      return "void";
    case "uncollectible":
      return "uncollectible";
    case "open":
      return invoice.attempt_count > 0 ? "payment_failed" : "invoiced";
    default:
      return "pending";
  }
}

/**
 * Bills one extra charge (toll, fine, damage...) on its own GST invoice and charges the driver's
 * saved card or bank account straight away. Each step is recorded before the next, and every
 * Stripe call has a stable idempotency key, so calling again after a crash or timeout is safe.
 * The final paid/failed status arrives by webhook (BECS debits take a few business days).
 */
export async function billExtraCharge(deps: Deps, chargeId: string): Promise<ExtraCharge> {
  const { stripe, store, config } = deps;
  let charge = await store.getCharge(chargeId);
  if (!charge) throw new FleetError(`Charge ${chargeId} not found`, "not_found");
  if (charge.finalized) return charge;
  if (!Number.isInteger(charge.amountCents) || charge.amountCents <= 0) {
    throw new FleetError("Charge amount must be a positive whole number of cents", "invalid_amount");
  }

  const rental = await store.getRental(charge.rentalId);
  if (!rental) throw new FleetError(`Rental ${charge.rentalId} not found`, "not_found");
  const driver = await store.getDriver(rental.driverId);
  const customerId = driver?.stripeCustomerId;
  if (!customerId) throw new FleetError(`Driver for rental ${rental.id} has not completed Checkout`, "invalid_state");

  const metadata = { charge_id: charge.id, rental_id: rental.id };

  if (!charge.invoiceId) {
    const invoice = await stripe.invoices.create(
      {
        customer: customerId,
        currency: config.currency,
        collection_method: "charge_automatically",
        auto_advance: true,
        automatic_tax: { enabled: true },
        pending_invoice_items_behavior: "exclude",
        description: charge.description.slice(0, 500),
        metadata,
      },
      { idempotencyKey: idempotencyKey("charge", charge.id, "invoice") },
    );
    charge = await store.saveCharge({ ...charge, invoiceId: invoice.id });
  }
  const invoiceId = charge.invoiceId as string;

  if (!charge.invoiceItemId) {
    const product = charge.kind === "pass_through" ? config.passThroughProductId : config.extraChargeProductId;
    const item = await stripe.invoiceItems.create(
      {
        customer: customerId,
        invoice: invoiceId,
        description: charge.description.slice(0, 500),
        price_data: {
          currency: config.currency,
          product,
          unit_amount: charge.amountCents,
          tax_behavior: "inclusive",
        },
        metadata,
      },
      { idempotencyKey: idempotencyKey("charge", charge.id, "item") },
    );
    charge = await store.saveCharge({ ...charge, invoiceItemId: item.id });
  }

  let invoice = await stripe.invoices.retrieve(invoiceId);
  if (invoice.status === "draft") {
    invoice = await stripe.invoices.finalizeInvoice(
      invoiceId,
      { auto_advance: true },
      { idempotencyKey: idempotencyKey("charge", charge.id, "finalize") },
    );
  }
  if (invoice.status === "open" && invoice.attempt_count === 0) {
    try {
      invoice = await stripe.invoices.pay(invoiceId, { off_session: true }, {
        idempotencyKey: idempotencyKey("charge", charge.id, "pay"),
      });
    } catch (error) {
      // A declined card is a normal outcome, not a crash: Stripe retries and emails the driver.
      if (!(error instanceof Stripe.errors.StripeCardError)) throw error;
      invoice = await stripe.invoices.retrieve(invoiceId);
    }
  }

  // A webhook may have saved a newer outcome meanwhile: never move a final status backwards.
  const status = chargeStatusFromInvoice(invoice);
  const saved = await updateWithRetry(
    () => store.getCharge(chargeId),
    (record) => store.saveCharge(record),
    (current) => ({ ...current, finalized: true, status: FINAL_STATUSES.has(current.status) ? current.status : status }),
  );
  if (!saved) throw new FleetError(`Charge ${chargeId} disappeared while billing`, "not_found");
  return saved;
}
