"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { siteOrigin } from "@/lib/auth-links";
import { PLANS, checkoutParams, isPaidPlan, type Entitlement } from "@/lib/billing";
import { requireSession } from "@/lib/dal";
import { env } from "@/lib/env";
import { stripe } from "@/lib/stripe";
import { adminClient, userClient } from "@/lib/supabase/server";
import type { ActionState } from "./types";

const NOT_READY = "Billing isn't switched on yet. Please try again later.";

async function ownerSession() {
  const session = await requireSession();
  if (session.role !== "owner") return null;
  return session;
}

/** The workspace's Stripe customer, created once and stored before Checkout. */
async function customerFor(workspaceId: string, workspaceName: string, email: string): Promise<string> {
  const admin = adminClient();
  const { data } = await admin.from("workspace_billing").select("stripe_customer_id").eq("workspace_id", workspaceId).single();
  if (data?.stripe_customer_id) return data.stripe_customer_id;
  const customer = await stripe().customers.create(
    { name: workspaceName, email, metadata: { workspace_id: workspaceId } },
    // The same workspace always gets the same customer, even if two clicks race.
    { idempotencyKey: `crm:customer:${workspaceId}` },
  );
  const { error } = await admin.rpc("billing_set_customer", { p_ws: workspaceId, p_customer: customer.id });
  if (error) throw new Error("could not store the Stripe customer");
  return customer.id;
}

export async function startCheckout(_: ActionState, form: FormData): Promise<ActionState> {
  const session = await ownerSession();
  if (!session) return { error: "Only the workspace owner can change the plan." };
  const plan = form.get("plan");
  if (!isPaidPlan(plan)) return { error: "Choose a plan." };

  const supabase = await userClient();
  const { data: ent } = await supabase.rpc("workspace_entitlement", { p_ws: session.workspaceId });
  const e = ent as Entitlement | null;
  if (e?.has_subscription && e.status !== "canceled" && e.status !== "incomplete_expired") {
    return { error: "You already have a plan. Use “Manage billing” to change it." };
  }

  let url: string | null;
  try {
    const prices = await stripe().prices.list({ lookup_keys: [PLANS[plan].lookupKey], active: true, limit: 1 });
    const price = prices.data[0];
    if (!price) return { error: NOT_READY };
    const customerId = await customerFor(session.workspaceId, session.workspaceName, session.email);
    const checkout = await stripe().checkout.sessions.create(
      checkoutParams({
        workspaceId: session.workspaceId,
        customerId,
        priceId: price.id,
        plan,
        origin: siteOrigin(process.env.SITE_URL, await headers()),
        trialEndsAt: e?.status === "trialing" ? e.trial_ends_at : null,
        automaticTax: env().STRIPE_AUTOMATIC_TAX === "on",
      }),
    );
    url = checkout.url;
  } catch {
    return { error: NOT_READY };
  }
  if (!url) return { error: NOT_READY };
  redirect(url);
}

export async function openBillingPortal(): Promise<ActionState> {
  const session = await ownerSession();
  if (!session) return { error: "Only the workspace owner can manage billing." };
  const { data } = await adminClient()
    .from("workspace_billing")
    .select("stripe_customer_id")
    .eq("workspace_id", session.workspaceId)
    .single();
  if (!data?.stripe_customer_id) return { error: "Choose a plan first." };
  let url: string;
  try {
    const portal = await stripe().billingPortal.sessions.create({
      customer: data.stripe_customer_id,
      return_url: `${siteOrigin(process.env.SITE_URL, await headers())}/billing`,
    });
    url = portal.url;
  } catch {
    return { error: NOT_READY };
  }
  redirect(url);
}
