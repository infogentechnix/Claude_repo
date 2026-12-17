"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/lib/dal";
import { planBlock } from "@/lib/entitlement";
import { sendAndRecord } from "@/lib/messaging";
import { serviceWindow } from "@/lib/rules";
import { adminClient, userClient } from "@/lib/supabase/server";
import type { ActionState } from "./types";

const uuid = z.uuid();

/** Loads a conversation through RLS, so it only resolves for members. */
async function loadConversation(conversationId: string) {
  const supabase = await userClient();
  const { data } = await supabase
    .from("conversations")
    .select("id, account_id, workspace_id, contacts(wa_id, opted_out, last_inbound_at)")
    .eq("id", conversationId)
    .maybeSingle();
  if (!data) return null;
  const contact = data.contacts as unknown as { wa_id: string; opted_out: boolean; last_inbound_at: string | null };
  return { ...data, contact };
}

export async function sendReply(_: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireSession();
  const input = z
    .object({ conversationId: uuid, body: z.string().trim().min(1, "Type a message").max(4096) })
    .safeParse({ conversationId: form.get("conversationId"), body: form.get("body") });
  if (!input.success) return { error: input.error.issues[0]?.message ?? "Invalid message" };

  const conv = await loadConversation(input.data.conversationId);
  if (!conv || conv.workspace_id !== session.workspaceId) return { error: "Conversation not found." };
  if (conv.contact.opted_out) return { error: "This contact replied STOP. You can't message them unless they send START." };
  if (!serviceWindow(conv.contact.last_inbound_at).open) {
    return { error: "The 24-hour reply window has closed. Send an approved template instead." };
  }
  const blocked = await planBlock(session.workspaceId, "send");
  if (blocked) return { error: blocked };

  const result = await sendAndRecord(adminClient(), {
    accountId: conv.account_id,
    conversationId: conv.id,
    message: { kind: "text", to: conv.contact.wa_id, body: input.data.body },
    sentBy: session.userId,
    preview: input.data.body,
  });
  revalidatePath(`/inbox/${conv.id}`);
  return result.ok ? { ok: "Sent" } : { error: `WhatsApp rejected the message: ${result.error}` };
}

const templateInput = z.object({
  contactId: uuid,
  name: z.string().regex(/^[a-z0-9_]{1,512}$/, "Template names use lowercase letters, numbers and _"),
  language: z.string().regex(/^[a-z]{2,3}(_[A-Z]{2})?$/, "Language looks like en or en_US"),
  params: z.string().max(2000),
});

/** Sends an approved template: the only way to message outside the 24h window. */
export async function sendTemplate(_: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireSession();
  const blocked = await planBlock(session.workspaceId, "send");
  if (blocked) return { error: blocked };
  const input = templateInput.safeParse({
    contactId: form.get("contactId"),
    name: form.get("name"),
    language: form.get("language") || "en",
    params: form.get("params") ?? "",
  });
  if (!input.success) return { error: input.error.issues[0]?.message ?? "Invalid template" };

  const supabase = await userClient();
  const { data: contact } = await supabase
    .from("contacts")
    .select("id, wa_id, opted_out, workspace_id")
    .eq("id", input.data.contactId)
    .maybeSingle();
  if (!contact || contact.workspace_id !== session.workspaceId) return { error: "Contact not found." };
  if (contact.opted_out) return { error: "This contact replied STOP. You can't message them." };

  const { data: account } = await supabase
    .from("whatsapp_accounts")
    .select("id")
    .eq("workspace_id", session.workspaceId)
    .order("created_at")
    .limit(1)
    .maybeSingle();
  if (!account) return { error: "Connect a WhatsApp number in Settings first." };

  // Membership is proven above; the server creates the conversation row.
  const admin = adminClient();
  const { data: conv, error } = await admin
    .from("conversations")
    .upsert(
      { workspace_id: session.workspaceId, contact_id: contact.id, account_id: account.id },
      { onConflict: "contact_id,account_id" },
    )
    .select("id")
    .single();
  if (error || !conv) return { error: "Could not open a conversation." };

  const params = input.data.params.split("|").map((p) => p.trim()).filter(Boolean).slice(0, 10);
  const result = await sendAndRecord(admin, {
    accountId: account.id,
    conversationId: conv.id,
    message: { kind: "template", to: contact.wa_id, name: input.data.name, language: input.data.language, bodyParams: params },
    sentBy: session.userId,
    preview: `[template] ${input.data.name}${params.length ? ` (${params.join(", ")})` : ""}`,
  });
  revalidatePath("/inbox");
  return result.ok ? { ok: "Template sent" } : { error: `WhatsApp rejected the template: ${result.error}` };
}

export async function updateConversation(form: FormData) {
  await requireSession();
  const input = z
    .object({
      id: uuid,
      status: z.enum(["open", "pending", "closed"]).optional(),
      assignedTo: z.union([uuid, z.literal("")]).optional(),
    })
    .safeParse({
      id: form.get("id"),
      status: form.get("status") ?? undefined,
      assignedTo: form.get("assignedTo") ?? undefined,
    });
  if (!input.success) return;
  const patch: Record<string, unknown> = {};
  if (input.data.status) patch.status = input.data.status;
  if (input.data.assignedTo !== undefined) patch.assigned_to = input.data.assignedTo || null;
  const supabase = await userClient();
  await supabase.from("conversations").update(patch).eq("id", input.data.id);
  revalidatePath(`/inbox/${input.data.id}`);
}

export async function markRead(conversationId: string) {
  await requireSession();
  if (!uuid.safeParse(conversationId).success) return;
  const supabase = await userClient();
  await supabase.from("conversations").update({ unread_count: 0 }).eq("id", conversationId).gt("unread_count", 0);
}
