"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/dal";
import { isPlanLimitError } from "@/lib/billing";
import { userClient } from "@/lib/supabase/server";
import type { ActionState } from "./types";

// Demo data lets a new client try the CRM before connecting WhatsApp.
// The database decides who may load or remove it (owners and admins).

function refresh() {
  for (const path of ["/dashboard", "/inbox", "/contacts", "/pipeline"]) revalidatePath(path);
}

export async function loadDemoData(): Promise<ActionState> {
  const session = await requireSession();
  if (session.role === "agent") return { error: "Only the owner or an admin can load demo data." };
  const supabase = await userClient();
  const { data, error } = await supabase.rpc("load_demo_data", { p_workspace: session.workspaceId });
  if (error) {
    if (error.code === "CR409") return { error: "Demo data is already loaded." };
    if (isPlanLimitError(error)) return { error: "Your trial or plan has ended. Choose a plan to load demo data." };
    return { error: "Could not load demo data." };
  }
  refresh();
  return { ok: `Added ${data} demo leads with WhatsApp chats. Open the Inbox to try replying.` };
}

export async function removeDemoData(): Promise<ActionState> {
  const session = await requireSession();
  if (session.role === "agent") return { error: "Only the owner or an admin can remove demo data." };
  const supabase = await userClient();
  const { data, error } = await supabase.rpc("remove_demo_data", { p_workspace: session.workspaceId });
  if (error) return { error: "Could not remove demo data." };
  refresh();
  return { ok: `Removed ${data} demo leads and their chats.` };
}
