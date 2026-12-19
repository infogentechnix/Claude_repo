import "server-only";
import { cache } from "react";
import { DEFAULT_PRICES, pricesFromRows, type PlanPrices } from "@/lib/billing";
import { userClient } from "@/lib/supabase/server";

/**
 * The monthly prices new sign-ups pay, as set on the admin page. Readable by
 * anyone (public.plan_prices). Falls back to the built-in prices if the
 * database can't be read, so a public page never breaks over it.
 */
export const getPlanPrices = cache(async (): Promise<PlanPrices> => {
  try {
    const supabase = await userClient();
    const { data, error } = await supabase.from("plan_prices").select("plan, amount_cents");
    if (error) return DEFAULT_PRICES;
    return pricesFromRows(data);
  } catch {
    return DEFAULT_PRICES;
  }
});
