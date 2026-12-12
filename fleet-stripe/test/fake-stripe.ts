/**
 * A small in-memory stand-in for the parts of Stripe this module calls.
 * It honours idempotency keys (same key → same object, different params → error, like Stripe)
 * and lets tests change object state to simulate what Stripe does between calls.
 */
import Stripe from "stripe";
import type { StripeApi } from "../src/client.js";
import type { FleetStripeConfig } from "../src/config.js";

type AnyObj = Record<string, unknown> & { id: string };

export const testConfig: FleetStripeConfig = {
  secretKey: "sk_test_fake",
  webhookSecret: "whsec_test_secret",
  appUrl: "https://fleet.example",
  weeklyRentPriceId: "price_rent",
  bondPriceId: "price_bond",
  extraChargeProductId: "prod_extra",
  passThroughProductId: "prod_pass",
  portalConfigurationId: "bpc_portal",
  currency: "aud",
};

export class FakeStripe {
  readonly calls: Array<{ method: string; params: unknown; key?: string }> = [];
  readonly sessions = new Map<string, AnyObj>();
  readonly subscriptions = new Map<string, AnyObj>();
  readonly invoices = new Map<string, AnyObj>();
  readonly invoiceLines = new Map<string, AnyObj[]>();
  readonly creditNotes = new Map<string, AnyObj>();
  /** Set to make the next `pay` call decline. */
  declineNextPay = false;
  /** Methods whose next call does the work in Stripe and then times out before answering. */
  readonly failAfter = new Set<string>();
  private readonly keys = new Map<string, { params: string; result: AnyObj }>();
  private seq = 0;

  private nextId(prefix: string) {
    this.seq += 1;
    return `${prefix}_${this.seq}`;
  }

  private idem(method: string, params: unknown, key: string | undefined, make: () => AnyObj): AnyObj {
    this.calls.push({ method, params, ...(key ? { key } : {}) });
    const serial = JSON.stringify(params);
    if (key) {
      const seen = this.keys.get(key);
      if (seen) {
        if (seen.params !== serial) throw new Error(`Idempotency key ${key} reused with different parameters`);
        return seen.result;
      }
    }
    const result = make();
    if (key) this.keys.set(key, { params: serial, result });
    if (this.failAfter.delete(method)) throw new Error(`network timeout after ${method}`);
    return result;
  }

  countCalls(method: string) {
    return this.calls.filter((c) => c.method === method).length;
  }

  /** Simulates the driver finishing Checkout: creates the subscription and the first invoice. */
  completeCheckout(sessionId: string, invoiceStatus: "paid" | "open" = "paid") {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`no session ${sessionId}`);
    const subId = this.nextId("sub");
    const invId = this.nextId("in");
    this.invoices.set(invId, {
      id: invId,
      status: invoiceStatus,
      attempt_count: 1,
      total: session.amount_total,
      metadata: {},
      parent: { subscription_details: { subscription: subId, metadata: { rental_id: session.client_reference_id } } },
    });
    this.invoiceLines.set(invId, [
      { id: "il_rent", amount: 35000, pricing: { price_details: { price: "price_rent", product: "prod_r" } } },
      { id: "il_bond", amount: 100000, pricing: { price_details: { price: "price_bond", product: "prod_b" } } },
    ]);
    this.subscriptions.set(subId, {
      id: subId,
      status: invoiceStatus === "paid" ? "active" : "incomplete",
      latest_invoice: invId,
      metadata: { rental_id: session.client_reference_id },
    });
    this.sessions.set(sessionId, { ...session, status: "complete", subscription: subId, url: null });
    return { subscriptionId: subId, invoiceId: invId };
  }

  api(): StripeApi {
    const self = this;
    const api = {
      customers: {
        create: async (params: Record<string, unknown>, opts?: { idempotencyKey?: string }) =>
          self.idem("customers.create", params, opts?.idempotencyKey, () => ({ ...params, id: self.nextId("cus") })),
      },
      checkout: {
        sessions: {
          create: async (params: Record<string, unknown>, opts?: { idempotencyKey?: string }) =>
            self.idem("checkout.sessions.create", params, opts?.idempotencyKey, () => {
              const id = self.nextId("cs_test");
              const session = {
                id,
                mode: params.mode,
                status: "open",
                url: `https://checkout.stripe.test/${id}`,
                currency: "aud",
                amount_total: 135000,
                client_reference_id: params.client_reference_id,
                subscription: null,
              };
              self.sessions.set(id, session);
              return session;
            }),
          retrieve: async (id: string) => {
            self.calls.push({ method: "checkout.sessions.retrieve", params: id });
            const s = self.sessions.get(id);
            if (!s) throw new Error(`no session ${id}`);
            return { ...s };
          },
        },
      },
      subscriptions: {
        retrieve: async (id: string) => {
          self.calls.push({ method: "subscriptions.retrieve", params: id });
          const s = self.subscriptions.get(id);
          if (!s) throw new Error(`no subscription ${id}`);
          return { ...s };
        },
      },
      invoices: {
        create: async (params: Record<string, unknown>, opts?: { idempotencyKey?: string }) =>
          self.idem("invoices.create", params, opts?.idempotencyKey, () => {
            const inv = { id: self.nextId("in"), status: "draft", attempt_count: 0, total: 0, metadata: params.metadata, parent: null };
            self.invoices.set(inv.id, inv);
            return inv;
          }),
        retrieve: async (id: string) => {
          self.calls.push({ method: "invoices.retrieve", params: id });
          const inv = self.invoices.get(id);
          if (!inv) throw new Error(`no invoice ${id}`);
          return { ...inv };
        },
        finalizeInvoice: async (id: string, params: Record<string, unknown>, opts?: { idempotencyKey?: string }) =>
          self.idem("invoices.finalizeInvoice", { id, ...params }, opts?.idempotencyKey, () => {
            const inv = { ...(self.invoices.get(id) as AnyObj), status: "open" };
            self.invoices.set(id, inv);
            return inv;
          }),
        pay: async (id: string, params: Record<string, unknown>, opts?: { idempotencyKey?: string }) => {
          if (self.declineNextPay) {
            self.declineNextPay = false;
            self.calls.push({ method: "invoices.pay", params: { id, ...params } });
            self.invoices.set(id, { ...(self.invoices.get(id) as AnyObj), attempt_count: 1 });
            throw new Stripe.errors.StripeCardError({ type: "card_error", message: "Your card was declined." });
          }
          return self.idem("invoices.pay", { id, ...params }, opts?.idempotencyKey, () => {
            const inv = { ...(self.invoices.get(id) as AnyObj), status: "paid", attempt_count: 1 };
            self.invoices.set(id, inv);
            return inv;
          });
        },
        listLineItems: async (id: string) => ({ data: self.invoiceLines.get(id) ?? [] }),
      },
      invoiceItems: {
        create: async (params: Record<string, unknown>, opts?: { idempotencyKey?: string }) =>
          self.idem("invoiceItems.create", params, opts?.idempotencyKey, () => {
            const invoiceId = params.invoice as string;
            const amount = (params.price_data as { unit_amount: number }).unit_amount;
            const inv = self.invoices.get(invoiceId) as AnyObj;
            self.invoices.set(invoiceId, { ...inv, total: (inv.total as number) + amount });
            return { id: self.nextId("ii") };
          }),
      },
      creditNotes: {
        create: async (params: Record<string, unknown>, opts?: { idempotencyKey?: string }) =>
          self.idem("creditNotes.create", params, opts?.idempotencyKey, () => {
            const cn = { ...params, id: self.nextId("cn") };
            self.creditNotes.set(cn.id, cn);
            return cn;
          }),
      },
      billingPortal: {
        sessions: {
          create: async (params: Record<string, unknown>) => {
            self.calls.push({ method: "billingPortal.sessions.create", params });
            return { id: self.nextId("bps"), url: "https://billing.stripe.test/session" };
          },
        },
      },
    };
    return api as unknown as StripeApi;
  }
}

/** A real SDK instance, used only for offline webhook signing and verification. */
export const signer = new Stripe("sk_test_offline_signing_only");

export async function signedRequest(event: { id: string; type: string; data: { object: { id: string } } }, secret = testConfig.webhookSecret) {
  const payload = JSON.stringify({ object: "event", api_version: "2026-11-18.endive", created: 1, livemode: false, ...event });
  const header = await signer.webhooks.generateTestHeaderStringAsync({ payload, secret });
  return new Request("https://fleet.example/api/stripe/webhook", {
    method: "POST",
    headers: { "stripe-signature": header, "content-type": "application/json" },
    body: payload,
  });
}
