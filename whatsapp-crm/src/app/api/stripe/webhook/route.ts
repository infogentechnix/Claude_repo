import { NextResponse, type NextRequest } from "next/server";
import type Stripe from "stripe";
import { applyStripeEvent } from "@/lib/billing";
import { env } from "@/lib/env";
import { stripe, webCrypto } from "@/lib/stripe";
import { adminClient } from "@/lib/supabase/server";

const MAX_BODY_BYTES = 512_000;

// Stripe posts subscription changes here. The signature is checked on the raw
// body; anything we can't apply returns 500 so Stripe retries it later.
export async function POST(request: NextRequest) {
  const signature = request.headers.get("stripe-signature");
  if (!signature) return new NextResponse("Missing signature", { status: 400 });
  const payload = await request.text();
  if (payload.length > MAX_BODY_BYTES) return new NextResponse("Too large", { status: 413 });

  let event: Stripe.Event;
  try {
    event = await stripe().webhooks.constructEventAsync(payload, signature, env().STRIPE_WEBHOOK_SECRET, undefined, webCrypto);
  } catch {
    return new NextResponse("Invalid signature", { status: 400 });
  }

  const admin = adminClient();
  try {
    const outcome = await applyStripeEvent(
      {
        retrieveSubscription: (id) => stripe().subscriptions.retrieve(id),
        async sync(row) {
          const { error } = await admin.rpc("billing_sync", {
            p_ws: row.workspaceId,
            p_customer: row.customerId,
            p_subscription: row.subscriptionId,
            p_plan: row.plan,
            p_status: row.status,
            p_trial_end: row.trialEnd,
            p_period_end: row.periodEnd,
            p_cancel_at_period_end: row.cancelAtPeriodEnd,
          });
          if (error) throw new Error(error.message);
        },
      },
      event,
    );
    return NextResponse.json({ received: true, outcome });
  } catch (error) {
    console.error(`Stripe event ${event.id} (${event.type}) not applied:`, error instanceof Error ? error.message : "unknown");
    return new NextResponse("Not applied; retry later", { status: 500 });
  }
}
