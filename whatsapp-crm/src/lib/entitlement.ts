import "server-only";
import { cache } from "react";
import type { Entitlement } from "@/lib/billing";
import { userClient } from "@/lib/supabase/server";

/** The workspace's plan, limits and usage (null if the user isn't a member). */
export const getEntitlement = cache(async (workspaceId: string): Promise<Entitlement | null> => {
  const supabase = await userClient();
  const { data } = await supabase.rpc("workspace_entitlement", { p_ws: workspaceId });
  return (data as Entitlement | null) ?? null;
});

export type PlanNeed = "send" | "seat" | "link";

const ENDED = "Your free trial or plan has ended. The owner can choose a plan on the Billing page";

/**
 * Checks the plan before an action with side effects outside the database
 * (sending a WhatsApp message, emailing an invite). The database enforces the
 * same rules as a backstop. Returns a message to show, or null if allowed.
 */
export async function planBlock(workspaceId: string, need: PlanNeed): Promise<string | null> {
  const e = await getEntitlement(workspaceId);
  if (!e) return "Workspace not found.";
  if (!e.active) {
    return `${ENDED} to ${need === "send" ? "keep replying" : need === "seat" ? "add people" : "create links"}.`;
  }
  if (need === "seat" && e.seat_limit !== null && e.seats_used >= e.seat_limit) {
    return `Your plan includes ${e.seat_limit} users. Upgrade on the Billing page to add more.`;
  }
  if (need === "link" && e.link_limit !== null && e.links_used >= e.link_limit) {
    return `Your plan includes ${e.link_limit} lead links. Upgrade on the Billing page to add more.`;
  }
  return null;
}
