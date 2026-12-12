# fleet-stripe

Stripe payments, invoicing and GST for **Fleet Manager** (fleet-manager.com.au). Rideshare car operators use it to collect weekly rent, a bond and extra charges from drivers.

It is built separately on purpose. Once the main Fleet Manager code is available, merge it in like this:

1. Copy `src/` into the main app.
2. Implement `FleetStore` over the app's database, following `schema.sql`.
3. Wire up the routes from `examples/routes.ts`.

The code is framework-agnostic TypeScript. It uses web-standard `Request` and `Response`, so it runs in Next.js route handlers, Cloudflare Workers or Node.

## What it does

| Flow | Function | Stripe objects |
|---|---|---|
| Driver signs up for a car | `startRentalCheckout` | A Customer, then a hosted Checkout in subscription mode. Checkout charges the weekly rent (GST inclusive) and the bond, with Stripe Tax applied and a billing address. |
| Weekly rent | automatic | A Subscription that charges the saved payment method every week. |
| Toll, damage, excess or fine | `billExtraCharge` | A separate invoice per charge, charged automatically. It uses the "Rental extra charge" product if taxable, or "Pass-through charge (GST-free)" if not. |
| Return the bond | `refundBond` | A credit note on the bond line of the first invoice, refunded to the driver. Partial refunds are allowed. |
| Driver updates their card or bank, or downloads invoices | `createPortalLink` | The Customer portal. Drivers can't cancel there; you end rentals from the app. |
| Keep the app in sync | `handleWebhookRequest` | Verified webhooks; the event list is `WEBHOOK_EVENTS` in `src/webhooks.ts`. |

### Reliability rules it follows

- **Idempotency:** every Stripe call has a stable idempotency key, so a retry after a timeout never charges twice.
- **Save first:** each Stripe ID is saved as soon as it comes back.
- **Webhook checks:** each webhook is signature-checked and applied only once.
- **Fresh data:** the handler re-reads the object from Stripe instead of trusting the event payload.
- **Early webhooks:** a webhook that arrives before the app's own save gets a 500, so Stripe retries it.
- **Compare-and-set:** records are saved against a `version`, so an older update can't overwrite a newer one.
- **No going back:** a paid charge never moves back to failed.

## Setup

```bash
cd fleet-stripe
npm install
cp .env.example .env   # add the sandbox secret key and webhook secret
npm test               # mocked Stripe, no network
npm run typecheck
```

The IDs in `.env.example` belong to the **FleetSyncPro sandbox** (test mode). Live mode needs its own products, prices and portal configuration.

## Before going live

- [ ] **Stripe Tax:** add the ABN and Australian GST registration under Tax → Registrations. Until then Stripe calculates no GST.
- [ ] **Accountant check:** confirm the tax categories.
  - Rent and extras use General – Services (10% GST).
  - The bond and pass-through fines are set as nontaxable.
- [ ] **Payment methods:** turn on cards and BECS Direct Debit. BECS takes about 3 business days to clear, so a rental stays in `pending_payment` until then.
- [ ] **Failed payments:** turn on Smart Retries and failed-payment emails (Billing → Revenue recovery).
- [ ] **Branding:** add a logo, colours and business details for invoices.
- [ ] **Webhook endpoint:** create a live endpoint subscribed to `WEBHOOK_EVENTS`.
- [ ] **Terms:** publish terms covering weekly automatic charges and extra charges.
- [ ] **Security audit:** run the 18-lock security audit before deploying.
