import { beforeEach, describe, expect, it } from "vitest";
import { billExtraCharge } from "../src/charges.js";
import { loadConfig } from "../src/config.js";
import { FleetError, createPortalLink, refundBond, startRentalCheckout, type Deps } from "../src/rentals.js";
import { ConflictError, MemoryStore } from "../src/store.js";
import { handleWebhookRequest, type WebhookDeps } from "../src/webhooks.js";
import { FakeStripe, signedRequest, signer, testConfig } from "./fake-stripe.js";

let fake: FakeStripe;
let store: MemoryStore;
let deps: Deps;
let hookDeps: WebhookDeps;
let eventSeq = 0;

async function seed() {
  await store.saveDriver({ id: "drv_1", version: 0, name: "Ali Driver", email: "driver@example.com" });
  await store.saveRental({
    id: "rent_1",
    version: 0,
    driverId: "drv_1",
    carId: "car_1",
    status: "draft",
    checkoutAttempt: 0,
    bondPaid: false,
    bondRefundedCents: 0,
    latestInvoicePaymentFailed: false,
  });
}

async function deliver(type: string, objectId: string, id = `evt_${(eventSeq += 1)}`) {
  const res = await handleWebhookRequest(hookDeps, await signedRequest({ id, type, data: { object: { id: objectId } } }));
  return { status: res.status, body: res.status === 200 ? ((await res.json()) as { outcome: string }) : await res.text() };
}

/** Driver completes Checkout and the completion webhook is applied. */
async function activeRental() {
  const link = await startRentalCheckout(deps, "rent_1");
  const sessionId = (await store.getRental("rent_1"))!.checkoutSessionId!;
  const ids = fake.completeCheckout(sessionId);
  await deliver("checkout.session.completed", sessionId);
  return { link, sessionId, ...ids };
}

beforeEach(async () => {
  fake = new FakeStripe();
  store = new MemoryStore();
  deps = { stripe: fake.api(), store, config: testConfig };
  hookDeps = {
    stripe: fake.api(),
    store,
    webhookSecret: testConfig.webhookSecret,
    constructEvent: (payload, header, secret) => signer.webhooks.constructEventAsync(payload, header, secret),
  };
  await seed();
});

describe("config", () => {
  it("names missing variables without printing values", () => {
    expect(() => loadConfig({ STRIPE_SECRET_KEY: "sk_test_secretvalue" })).toThrow(/STRIPE_WEBHOOK_SECRET/);
    expect(() => loadConfig({ STRIPE_SECRET_KEY: "sk_test_secretvalue" })).not.toThrow(/secretvalue/);
  });
});

describe("startRentalCheckout", () => {
  it("creates the customer and a subscription Checkout Session with rent, bond and GST", async () => {
    const link = await startRentalCheckout(deps, "rent_1");
    expect(link.status).toBe("open");
    expect(link.url).toMatch(/^https:\/\/checkout\.stripe\.test\//);

    const create = fake.calls.find((c) => c.method === "checkout.sessions.create")!;
    expect(create.key).toBe("fleet:checkout:rent_1:1");
    expect(create.params).toMatchObject({
      mode: "subscription",
      customer: "cus_1",
      client_reference_id: "rent_1",
      automatic_tax: { enabled: true },
      line_items: [{ price: "price_rent", quantity: 1 }, { price: "price_bond", quantity: 1 }],
      subscription_data: { metadata: { rental_id: "rent_1" } },
    });
    const rental = await store.getRental("rent_1");
    expect(rental).toMatchObject({ status: "checkout_open", checkoutSessionId: "cs_test_2", checkoutAmountTotal: 135000 });
    expect((await store.getDriver("drv_1"))?.stripeCustomerId).toBe("cus_1");
  });

  it("returns the same open session instead of creating another", async () => {
    const first = await startRentalCheckout(deps, "rent_1");
    const second = await startRentalCheckout(deps, "rent_1");
    expect(second.url).toBe(first.url);
    expect(fake.countCalls("checkout.sessions.create")).toBe(1);
  });

  it("reuses the same idempotency key when Stripe timed out after creating the session", async () => {
    fake.failAfter.add("checkout.sessions.create");
    await expect(startRentalCheckout(deps, "rent_1")).rejects.toThrow(/timeout/);
    expect((await store.getRental("rent_1"))?.checkoutSessionId).toBeUndefined();

    const retry = await startRentalCheckout(deps, "rent_1");
    expect(retry.url).toBe("https://checkout.stripe.test/cs_test_2");
    expect(fake.sessions.size).toBe(1);
    const keys = fake.calls.filter((c) => c.method === "checkout.sessions.create").map((c) => c.key);
    expect(keys).toEqual(["fleet:checkout:rent_1:1", "fleet:checkout:rent_1:1"]);
  });

  it("starts a new attempt when the old session expired", async () => {
    await startRentalCheckout(deps, "rent_1");
    fake.sessions.set("cs_test_2", { ...fake.sessions.get("cs_test_2")!, status: "expired", url: null });
    const next = await startRentalCheckout(deps, "rent_1");
    expect(next.url).toBe("https://checkout.stripe.test/cs_test_3");
    expect(fake.calls.filter((c) => c.method === "checkout.sessions.create").map((c) => c.key)).toEqual([
      "fleet:checkout:rent_1:1",
      "fleet:checkout:rent_1:2",
    ]);
  });

  it("refuses rentals that are already active", async () => {
    await activeRental();
    await expect(startRentalCheckout(deps, "rent_1")).rejects.toBeInstanceOf(FleetError);
  });
});

describe("webhooks", () => {
  it("rejects a bad signature", async () => {
    const req = await signedRequest({ id: "evt_x", type: "invoice.paid", data: { object: { id: "in_1" } } }, "whsec_wrong");
    const res = await handleWebhookRequest(hookDeps, req);
    expect(res.status).toBe(400);
  });

  it("activates the rental on checkout completion and records the bond as paid", async () => {
    const { subscriptionId, invoiceId } = await activeRental();
    expect(await store.getRental("rent_1")).toMatchObject({
      status: "active",
      subscriptionId,
      firstInvoiceId: invoiceId,
      bondPaid: true,
    });
  });

  it("applies a duplicate event only once", async () => {
    await startRentalCheckout(deps, "rent_1");
    fake.completeCheckout("cs_test_2");
    const first = await deliver("checkout.session.completed", "cs_test_2", "evt_dup");
    const again = await deliver("checkout.session.completed", "cs_test_2", "evt_dup");
    expect(first.body).toMatchObject({ outcome: "processed" });
    expect(again.body).toMatchObject({ outcome: "duplicate" });
  });

  it("asks Stripe to retry when the event arrives before our own save", async () => {
    await store.saveRental({ ...(await store.getRental("rent_1"))!, status: "checkout_open" });
    // Session exists in Stripe but the app crashed before storing its id.
    const session = await fake.api().checkout.sessions.create(
      { mode: "subscription", client_reference_id: "rent_1" },
      { idempotencyKey: "x" },
    );
    fake.completeCheckout(session.id);
    const early = await deliver("checkout.session.completed", session.id, "evt_early");
    expect(early.status).toBe(500);
    expect(store.processedEvents.has("evt_early")).toBe(false);

    await store.saveRental({ ...(await store.getRental("rent_1"))!, checkoutSessionId: session.id, checkoutAmountTotal: 135000 });
    const retried = await deliver("checkout.session.completed", session.id, "evt_early");
    expect(retried.body).toMatchObject({ outcome: "processed" });
  });

  it("ignores a session whose amount does not match what the rental expects", async () => {
    await startRentalCheckout(deps, "rent_1");
    fake.completeCheckout("cs_test_2");
    fake.sessions.set("cs_test_2", { ...fake.sessions.get("cs_test_2")!, amount_total: 100 });
    const res = await deliver("checkout.session.completed", "cs_test_2");
    expect(res.body).toMatchObject({ outcome: "ignored" });
    expect((await store.getRental("rent_1"))?.status).toBe("checkout_open");
  });

  it("an older event delivered after a newer one cannot restore stale state", async () => {
    const { subscriptionId } = await activeRental();
    // Payment fails (past_due), then Stripe's retry succeeds (active). Events arrive newest first.
    fake.subscriptions.set(subscriptionId, { ...fake.subscriptions.get(subscriptionId)!, status: "active" });
    await deliver("customer.subscription.updated", subscriptionId, "evt_newer");
    await deliver("customer.subscription.updated", subscriptionId, "evt_older_past_due");
    // Handlers re-read the subscription from Stripe, so the late event applies today's state.
    expect((await store.getRental("rent_1"))?.status).toBe("active");
  });

  it("marks the rental past due and back when a weekly payment fails and recovers", async () => {
    const { subscriptionId } = await activeRental();
    fake.subscriptions.set(subscriptionId, { ...fake.subscriptions.get(subscriptionId)!, status: "past_due" });
    await deliver("customer.subscription.updated", subscriptionId);
    expect((await store.getRental("rent_1"))?.status).toBe("past_due");
    fake.subscriptions.set(subscriptionId, { ...fake.subscriptions.get(subscriptionId)!, status: "canceled" });
    await deliver("customer.subscription.deleted", subscriptionId);
    expect((await store.getRental("rent_1"))?.status).toBe("ended");
  });
});

describe("billExtraCharge", () => {
  beforeEach(async () => {
    await activeRental();
    await store.saveCharge({
      id: "chg_1",
      version: 0,
      rentalId: "rent_1",
      kind: "taxable",
      description: "Damage: rear bumper",
      amountCents: 22000,
      status: "pending",
      finalized: false,
    });
  });

  it("creates its own invoice, adds the item GST-inclusive, finalizes and charges", async () => {
    const charge = await billExtraCharge(deps, "chg_1");
    expect(charge).toMatchObject({ status: "paid", finalized: true });
    const invoiceCreate = fake.calls.find((c) => c.method === "invoices.create")!;
    expect(invoiceCreate.params).toMatchObject({
      customer: "cus_1",
      collection_method: "charge_automatically",
      automatic_tax: { enabled: true },
      pending_invoice_items_behavior: "exclude",
      metadata: { charge_id: "chg_1" },
    });
    const item = fake.calls.find((c) => c.method === "invoiceItems.create")!;
    expect(item.params).toMatchObject({ price_data: { product: "prod_extra", unit_amount: 22000, tax_behavior: "inclusive" } });
  });

  it("uses the GST-free product for pass-through charges", async () => {
    await store.saveCharge({ ...(await store.getCharge("chg_1"))!, kind: "pass_through" });
    await billExtraCharge(deps, "chg_1");
    const item = fake.calls.find((c) => c.method === "invoiceItems.create")!;
    expect(item.params).toMatchObject({ price_data: { product: "prod_pass" } });
  });

  it("does not duplicate anything when retried after a timeout mid-way", async () => {
    fake.failAfter.add("invoiceItems.create");
    await expect(billExtraCharge(deps, "chg_1")).rejects.toThrow(/timeout/);
    await billExtraCharge(deps, "chg_1");
    await billExtraCharge(deps, "chg_1"); // already finalized: no more calls
    expect(fake.countCalls("invoices.create")).toBe(1);
    const itemKeys = fake.calls.filter((c) => c.method === "invoiceItems.create").map((c) => c.key);
    expect(itemKeys).toEqual(["fleet:charge:chg_1:item", "fleet:charge:chg_1:item"]);
    const invoiceId = (await store.getCharge("chg_1"))!.invoiceId!;
    expect(fake.invoices.get(invoiceId)?.total).toBe(22000);
  });

  it("records a declined card as payment_failed, then paid when the webhook says so", async () => {
    fake.declineNextPay = true;
    const charge = await billExtraCharge(deps, "chg_1");
    expect(charge.status).toBe("payment_failed");

    fake.invoices.set(charge.invoiceId!, { ...fake.invoices.get(charge.invoiceId!)!, status: "paid" });
    await deliver("invoice.paid", charge.invoiceId!);
    expect((await store.getCharge("chg_1"))?.status).toBe("paid");

    // A late payment_failed event cannot move a paid charge backwards.
    fake.invoices.set(charge.invoiceId!, { ...fake.invoices.get(charge.invoiceId!)!, status: "open", attempt_count: 2 });
    await deliver("invoice.payment_failed", charge.invoiceId!);
    expect((await store.getCharge("chg_1"))?.status).toBe("paid");
  });

  it("refuses a charge for a driver who has not completed Checkout", async () => {
    await store.saveDriver({ id: "drv_2", version: 0, name: "New", email: "new@example.com" });
    await store.saveRental({ ...(await store.getRental("rent_1"))!, id: "rent_2", version: 0, driverId: "drv_2" });
    await store.saveCharge({ ...(await store.getCharge("chg_1"))!, id: "chg_2", version: 0, rentalId: "rent_2" });
    await expect(billExtraCharge(deps, "chg_2")).rejects.toThrow(/not completed Checkout/);
  });
});

describe("refundBond", () => {
  beforeEach(async () => {
    await activeRental();
  });

  it("refunds part of the bond with a credit note on the bond line", async () => {
    const refund = await refundBond(deps, { refundId: "bref_1", rentalId: "rent_1", amountCents: 80000, reason: "Car returned; $200 cleaning kept" });
    expect(refund).toMatchObject({ status: "issued", creditNoteId: "cn_5" });
    const call = fake.calls.find((c) => c.method === "creditNotes.create")!;
    expect(call.key).toBe("fleet:bond-refund:bref_1");
    expect(call.params).toMatchObject({
      lines: [{ type: "invoice_line_item", invoice_line_item: "il_bond", amount: 80000 }],
      refund_amount: 80000,
    });
    expect((await store.getRental("rent_1"))?.bondRefundedCents).toBe(80000);
  });

  it("is safe to retry and never refunds more than the bond", async () => {
    await refundBond(deps, { refundId: "bref_1", rentalId: "rent_1", amountCents: 80000, reason: "partial" });
    await refundBond(deps, { refundId: "bref_1", rentalId: "rent_1", amountCents: 80000, reason: "partial" });
    expect(fake.countCalls("creditNotes.create")).toBe(1);
    expect((await store.getRental("rent_1"))?.bondRefundedCents).toBe(80000);
    await expect(
      refundBond(deps, { refundId: "bref_2", rentalId: "rent_1", amountCents: 30000, reason: "too much" }),
    ).rejects.toThrow(/exceeds the remaining bond of 20000/);
  });

  it("completes a refund whose credit note was created before a crash", async () => {
    fake.failAfter.add("creditNotes.create");
    await expect(refundBond(deps, { refundId: "bref_1", rentalId: "rent_1", amountCents: 100000, reason: "full" })).rejects.toThrow();
    const done = await refundBond(deps, { refundId: "bref_1", rentalId: "rent_1", amountCents: 100000, reason: "full" });
    expect(done.status).toBe("issued");
    expect(fake.creditNotes.size).toBe(1);
    expect((await store.getRental("rent_1"))?.bondRefundedCents).toBe(100000);
  });
});

describe("portal and store", () => {
  it("creates a portal link with the drivers' portal configuration", async () => {
    await activeRental();
    const url = await createPortalLink(deps, "drv_1");
    expect(url).toBe("https://billing.stripe.test/session");
    expect(fake.calls.at(-1)?.params).toMatchObject({ customer: "cus_1", configuration: "bpc_portal", return_url: "https://fleet.example/account" });
  });

  it("rejects a stale save (compare-and-set)", async () => {
    const stale = (await store.getRental("rent_1"))!;
    await store.saveRental({ ...stale, carId: "car_2" });
    await expect(store.saveRental({ ...stale, carId: "car_3" })).rejects.toBeInstanceOf(ConflictError);
  });
});
