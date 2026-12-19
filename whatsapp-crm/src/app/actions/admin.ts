"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { changePlanPrice, type PricingStripe } from "@/lib/admin-pricing";
import { formatAud, isPaidPlan, parseAudToCents } from "@/lib/billing";
import { getPlatformAdmin } from "@/lib/platform-admin";
import { stripe } from "@/lib/stripe";
import { userClient } from "@/lib/supabase/server";
import type { ActionState } from "./types";

// Every action re-checks admin status here, and the database functions check
// it again (auth.uid() in private.platform_admins), so neither alone is trusted.
const NOT_ADMIN: ActionState = { error: "Only ReplyBay admins can do this." };

export async function setPlanPrice(_: ActionState, form: FormData): Promise<ActionState> {
  if (!(await getPlatformAdmin())) return NOT_ADMIN;
  const plan = form.get("plan");
  if (!isPaidPlan(plan)) return { error: "Choose a plan." };
  const cents = parseAudToCents(form.get("amount"));
  if (cents === null) return { error: "Enter a price between A$1 and A$10,000, like 129 or 99.50." };

  let priceId: string;
  try {
    const r = await changePlanPrice(stripe() as unknown as PricingStripe, plan, cents);
    if (r.unchanged) return { ok: "That's already the price." };
    priceId = r.priceId;
  } catch (e) {
    return { error: e instanceof Error && e.message.startsWith("No active Stripe price") ? e.message : "Stripe couldn't change the price. Check the Stripe keys and try again." };
  }

  const supabase = await userClient();
  const { error } = await supabase.rpc("admin_set_plan_price", { p_plan: plan, p_amount_cents: cents, p_stripe_price_id: priceId });
  if (error) return { error: "The new price is live in Stripe but the site couldn't save it. Try again to update the site." };
  revalidatePath("/admin");
  return { ok: `New sign-ups now pay ${formatAud(cents / 100)} a month. Existing clients keep their price.` };
}

const Comp = z.object({
  workspace: z.uuid(),
  plan: z.enum(["starter", "growth", "pro"]),
  until: z.union([z.literal(""), z.iso.date()]),
  note: z.string().max(200),
});

export async function setComplimentary(_: ActionState, form: FormData): Promise<ActionState> {
  if (!(await getPlatformAdmin())) return NOT_ADMIN;
  const parsed = Comp.safeParse({
    workspace: form.get("workspace"),
    plan: form.get("plan"),
    until: form.get("until") ?? "",
    note: form.get("note") ?? "",
  });
  if (!parsed.success) return { error: "Check the plan, date and note (200 characters at most)." };
  const { workspace, plan, until, note } = parsed.data;
  // The plan runs to the end of the chosen day in Sydney.
  const untilIso = until ? new Date(`${until}T23:59:59+11:00`).toISOString() : null;
  if (untilIso && Date.parse(untilIso) <= Date.now()) return { error: "The end date must be in the future." };

  const supabase = await userClient();
  const { error } = await supabase.rpc("admin_set_complimentary", { p_ws: workspace, p_plan: plan, p_until: untilIso, p_note: note });
  if (error) return { error: "Couldn't save. Refresh and try again." };
  revalidatePath("/admin");
  return { ok: "Saved: this workspace is now free." };
}

export async function removeComplimentary(_: ActionState, form: FormData): Promise<ActionState> {
  if (!(await getPlatformAdmin())) return NOT_ADMIN;
  const workspace = z.uuid().safeParse(form.get("workspace"));
  if (!workspace.success) return { error: "Unknown workspace." };
  const supabase = await userClient();
  const { error } = await supabase.rpc("admin_set_complimentary", { p_ws: workspace.data, p_plan: null, p_until: null, p_note: null });
  if (error) return { error: "Couldn't save. Refresh and try again." };
  revalidatePath("/admin");
  return { ok: "Removed. The workspace is back on its normal plan or trial." };
}
