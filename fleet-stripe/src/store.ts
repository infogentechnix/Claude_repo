/**
 * Records this module keeps, and the storage interface it needs.
 * The real Fleet Manager app implements FleetStore over its own database (see schema.sql);
 * MemoryStore is for tests and local trials only.
 *
 * Every record carries a `version`. Saves are compare-and-set: a save whose version no longer
 * matches the stored one fails with ConflictError, so an older update can never overwrite a newer one.
 */

export interface Driver {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly email: string;
  readonly phone?: string;
  readonly stripeCustomerId?: string;
}

export type RentalStatus =
  | "draft" // created in the app, driver not sent to Stripe yet
  | "checkout_open" // driver has a Checkout link
  | "pending_payment" // Checkout done, first payment still processing (e.g. BECS takes days)
  | "active"
  | "past_due" // a weekly payment failed; Stripe is retrying
  | "ended";

export interface Rental {
  readonly id: string;
  readonly version: number;
  readonly driverId: string;
  readonly carId: string;
  readonly status: RentalStatus;
  /** Incremented before each new Checkout Session; part of its idempotency key. */
  readonly checkoutAttempt: number;
  readonly checkoutSessionId?: string;
  /** Total Stripe quoted when the session was created; checked again on completion. */
  readonly checkoutAmountTotal?: number;
  readonly subscriptionId?: string;
  readonly subscriptionStatus?: string;
  /** First invoice: first week's rent plus the bond. */
  readonly firstInvoiceId?: string;
  readonly bondPaid: boolean;
  readonly bondRefundedCents: number;
  /** Set while a weekly invoice is unpaid after a failed attempt. */
  readonly latestInvoicePaymentFailed: boolean;
}

export type ChargeKind = "taxable" | "pass_through";
export type ChargeStatus = "pending" | "invoiced" | "paid" | "payment_failed" | "void" | "uncollectible";

/** A toll, fine, damage or other one-off charge recorded against a rental. */
export interface ExtraCharge {
  readonly id: string;
  readonly version: number;
  readonly rentalId: string;
  readonly kind: ChargeKind;
  readonly description: string;
  /** GST-inclusive amount in cents. */
  readonly amountCents: number;
  readonly status: ChargeStatus;
  readonly invoiceId?: string;
  readonly invoiceItemId?: string;
  readonly finalized: boolean;
}

export type BondRefundStatus = "pending" | "issued";

export interface BondRefund {
  readonly id: string;
  readonly version: number;
  readonly rentalId: string;
  readonly amountCents: number;
  readonly reason: string;
  readonly status: BondRefundStatus;
  readonly creditNoteId?: string;
}

export class ConflictError extends Error {
  constructor(kind: string, id: string) {
    super(`${kind} ${id} was changed by another request; reload and retry`);
    this.name = "ConflictError";
  }
}

/** Re-reads and re-applies `change` when a concurrent save wins, up to a few times. */
export async function updateWithRetry<T extends { version: number }>(
  load: () => Promise<T | undefined>,
  save: (record: T) => Promise<T>,
  change: (current: T) => T | undefined,
  attempts = 3,
): Promise<T | undefined> {
  for (let i = 0; ; i += 1) {
    const current = await load();
    if (!current) return undefined;
    const next = change(current);
    if (!next) return current;
    try {
      return await save(next);
    } catch (error) {
      if (!(error instanceof ConflictError) || i + 1 >= attempts) throw error;
    }
  }
}

export interface FleetStore {
  getDriver(id: string): Promise<Driver | undefined>;
  getRental(id: string): Promise<Rental | undefined>;
  findRentalBySubscription(subscriptionId: string): Promise<Rental | undefined>;
  getCharge(id: string): Promise<ExtraCharge | undefined>;
  findChargeByInvoice(invoiceId: string): Promise<ExtraCharge | undefined>;
  getBondRefund(id: string): Promise<BondRefund | undefined>;

  /** Inserts (version 0 → 1) or updates when `record.version` matches the stored version. Returns the saved record. */
  saveDriver(record: Driver): Promise<Driver>;
  saveRental(record: Rental): Promise<Rental>;
  saveCharge(record: ExtraCharge): Promise<ExtraCharge>;
  saveBondRefund(record: BondRefund): Promise<BondRefund>;

  /**
   * Sets the refund to "issued" with its credit note and adds its amount to the rental's
   * bondRefundedCents, atomically (one database transaction). Does nothing if already issued.
   */
  markBondRefundIssued(refundId: string, creditNoteId: string): Promise<BondRefund>;

  /**
   * Runs `apply` unless the Stripe event was already processed, and marks it processed only if
   * `apply` succeeds. A database implementation must do both in one transaction.
   * Returns false for a duplicate event.
   */
  processEventOnce(eventId: string, apply: () => Promise<void>): Promise<boolean>;
}

interface Versioned {
  readonly id: string;
  readonly version: number;
}

function casSave<T extends Versioned>(table: Map<string, T>, kind: string, record: T): T {
  const current = table.get(record.id);
  const currentVersion = current?.version ?? 0;
  if (record.version !== currentVersion) throw new ConflictError(kind, record.id);
  const saved = { ...record, version: currentVersion + 1 };
  table.set(record.id, saved);
  return saved;
}

/** In-memory FleetStore for tests and local trials. Not durable. */
export class MemoryStore implements FleetStore {
  readonly drivers = new Map<string, Driver>();
  readonly rentals = new Map<string, Rental>();
  readonly charges = new Map<string, ExtraCharge>();
  readonly bondRefunds = new Map<string, BondRefund>();
  readonly processedEvents = new Set<string>();

  async getDriver(id: string) {
    return this.drivers.get(id);
  }
  async getRental(id: string) {
    return this.rentals.get(id);
  }
  async findRentalBySubscription(subscriptionId: string) {
    return [...this.rentals.values()].find((r) => r.subscriptionId === subscriptionId);
  }
  async getCharge(id: string) {
    return this.charges.get(id);
  }
  async findChargeByInvoice(invoiceId: string) {
    return [...this.charges.values()].find((c) => c.invoiceId === invoiceId);
  }
  async getBondRefund(id: string) {
    return this.bondRefunds.get(id);
  }
  async saveDriver(record: Driver) {
    return casSave(this.drivers, "Driver", record);
  }
  async saveRental(record: Rental) {
    return casSave(this.rentals, "Rental", record);
  }
  async saveCharge(record: ExtraCharge) {
    return casSave(this.charges, "Charge", record);
  }
  async saveBondRefund(record: BondRefund) {
    return casSave(this.bondRefunds, "Bond refund", record);
  }
  async markBondRefundIssued(refundId: string, creditNoteId: string) {
    const refund = this.bondRefunds.get(refundId);
    if (!refund) throw new Error(`Bond refund ${refundId} not found`);
    if (refund.status === "issued") return refund;
    const rental = this.rentals.get(refund.rentalId);
    if (!rental) throw new Error(`Rental ${refund.rentalId} not found`);
    // Both writes happen synchronously here, which is atomic for an in-memory store.
    this.rentals.set(rental.id, {
      ...rental,
      version: rental.version + 1,
      bondRefundedCents: rental.bondRefundedCents + refund.amountCents,
    });
    const issued = { ...refund, version: refund.version + 1, status: "issued" as const, creditNoteId };
    this.bondRefunds.set(refund.id, issued);
    return issued;
  }

  async processEventOnce(eventId: string, apply: () => Promise<void>) {
    if (this.processedEvents.has(eventId)) return false;
    await apply();
    this.processedEvents.add(eventId);
    return true;
  }
}
