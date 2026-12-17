"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { encryptSecret } from "@/lib/crypto";
import { requireManager, type Session } from "@/lib/dal";
import { isPlanLimitError } from "@/lib/billing";
import { planBlock } from "@/lib/entitlement";
import { env } from "@/lib/env";
import { adminClient, userClient } from "@/lib/supabase/server";
import { verifyNumber, WhatsAppApiError } from "@/lib/whatsapp/client";
import type { ActionState } from "./types";

const digits = z.string().trim().regex(/^[0-9]{5,30}$/, "IDs are numbers only — copy them from Meta's API Setup page");

async function audit(session: Session, action: string, detail: Record<string, unknown> = {}) {
  await adminClient().from("audit_log").insert({ workspace_id: session.workspaceId, actor: session.userId, action, detail });
}

async function guard(): Promise<Session | { error: string }> {
  try {
    return await requireManager();
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function connectNumber(_: ActionState, form: FormData): Promise<ActionState> {
  const session = await guard();
  if ("error" in session) return session;
  const input = z
    .object({
      phoneNumberId: digits,
      wabaId: digits,
      token: z.string().trim().min(20, "Paste the permanent System User token").max(1000),
      label: z.string().trim().max(100).optional(),
    })
    .safeParse({
      phoneNumberId: form.get("phoneNumberId"),
      wabaId: form.get("wabaId"),
      token: form.get("token"),
      label: form.get("label") || undefined,
    });
  if (!input.success) return { error: input.error.issues[0]?.message ?? "Invalid details" };

  // Prove the token works for this number before storing anything.
  let displayPhone = "";
  try {
    ({ displayPhone } = await verifyNumber({
      phoneNumberId: input.data.phoneNumberId,
      token: input.data.token,
      graphVersion: env().WHATSAPP_GRAPH_VERSION,
    }));
  } catch (e) {
    const msg = e instanceof WhatsAppApiError ? e.message : "Could not reach Meta";
    return { error: `Meta did not accept these details: ${msg}` };
  }

  const admin = adminClient();
  const { data: acc, error } = await admin
    .from("whatsapp_accounts")
    .insert({
      workspace_id: session.workspaceId,
      phone_number_id: input.data.phoneNumberId,
      waba_id: input.data.wabaId,
      display_phone: displayPhone,
      label: input.data.label ?? null,
    })
    .select("id")
    .single();
  if (error || !acc) return { error: error?.code === "23505" ? "This number is already connected." : "Could not save the number." };

  const { error: secretError } = await admin
    .from("whatsapp_account_secrets")
    .insert({ account_id: acc.id, access_token_enc: encryptSecret(input.data.token, acc.id) });
  if (secretError) {
    await admin.from("whatsapp_accounts").delete().eq("id", acc.id);
    return { error: "Could not store the token." };
  }
  await audit(session, "whatsapp.connect", { phone_number_id: input.data.phoneNumberId });
  revalidatePath("/settings");
  return { ok: `Connected ${displayPhone}` };
}

export async function removeNumber(form: FormData) {
  const session = await guard();
  if ("error" in session) return;
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return;
  await adminClient().from("whatsapp_accounts").delete().eq("id", id.data).eq("workspace_id", session.workspaceId);
  await audit(session, "whatsapp.remove", { id: id.data });
  revalidatePath("/settings");
}

export async function addMember(_: ActionState, form: FormData): Promise<ActionState> {
  const session = await guard();
  if ("error" in session) return session;
  const input = z
    .object({ email: z.email().max(254), role: z.enum(["admin", "agent"]) })
    .safeParse({ email: form.get("email"), role: form.get("role") });
  if (!input.success) return { error: "Enter a valid email." };
  if (input.data.role === "admin" && session.role !== "owner") return { error: "Only the owner can add admins." };
  // Checked before the invite email goes out; the database checks again on insert.
  const blocked = await planBlock(session.workspaceId, "seat");
  if (blocked) return { error: blocked };

  const admin = adminClient();
  let { data: userId } = await admin.rpc("user_id_by_email", { p_email: input.data.email });
  if (!userId) {
    const h = await headers();
    const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
    const { data, error } = await admin.auth.admin.inviteUserByEmail(input.data.email, { redirectTo: `${origin}/login` });
    if (error || !data.user) return { error: "Could not send the invite email." };
    userId = data.user.id;
  }
  const { error } = await admin
    .from("workspace_members")
    .insert({ workspace_id: session.workspaceId, user_id: userId, role: input.data.role });
  if (error) {
    if (isPlanLimitError(error)) return { error: error.message };
    return { error: error.code === "23505" ? "They are already a member." : "Could not add the member." };
  }
  await audit(session, "member.add", { email: input.data.email, role: input.data.role });
  revalidatePath("/settings");
  return { ok: `Added ${input.data.email}` };
}

export async function removeMember(form: FormData) {
  const session = await guard();
  if ("error" in session) return;
  const userId = z.uuid().safeParse(form.get("userId"));
  if (!userId.success || userId.data === session.userId) return;
  const admin = adminClient();
  const { data: target } = await admin
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", session.workspaceId)
    .eq("user_id", userId.data)
    .maybeSingle();
  // Nobody removes the owner; only the owner removes admins.
  if (!target || target.role === "owner" || (target.role === "admin" && session.role !== "owner")) return;
  await admin.from("workspace_members").delete().eq("workspace_id", session.workspaceId).eq("user_id", userId.data);
  await audit(session, "member.remove", { user_id: userId.data });
  revalidatePath("/settings");
}

export async function addAutoReply(_: ActionState, form: FormData): Promise<ActionState> {
  const session = await guard();
  if ("error" in session) return session;
  const input = z
    .object({
      keyword: z.string().trim().min(1).max(60),
      matchType: z.enum(["exact", "contains"]),
      reply: z.string().trim().min(1).max(4096),
    })
    .safeParse({ keyword: form.get("keyword"), matchType: form.get("matchType"), reply: form.get("reply") });
  if (!input.success) return { error: "Fill in a keyword and a reply." };
  const supabase = await userClient();
  const { error } = await supabase.from("auto_replies").insert({
    workspace_id: session.workspaceId,
    keyword: input.data.keyword.toLowerCase(),
    match_type: input.data.matchType,
    reply: input.data.reply,
  });
  if (error) return { error: error.code === "23505" ? "That keyword already has a reply." : "Could not save." };
  revalidatePath("/settings");
  return { ok: "Auto-reply added" };
}

export async function toggleAutoReply(form: FormData) {
  const session = await guard();
  if ("error" in session) return;
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return;
  const supabase = await userClient();
  await supabase.from("auto_replies").update({ active: form.get("active") === "true" }).eq("id", id.data);
  revalidatePath("/settings");
}

export async function deleteAutoReply(form: FormData) {
  const session = await guard();
  if ("error" in session) return;
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return;
  const supabase = await userClient();
  await supabase.from("auto_replies").delete().eq("id", id.data);
  revalidatePath("/settings");
}

export async function addStage(_: ActionState, form: FormData): Promise<ActionState> {
  const session = await guard();
  if ("error" in session) return session;
  const input = z
    .object({ name: z.string().trim().min(1).max(60), color: z.string().regex(/^#[0-9a-fA-F]{6}$/) })
    .safeParse({ name: form.get("name"), color: form.get("color") || "#64748b" });
  if (!input.success) return { error: "Give the stage a name." };
  const supabase = await userClient();
  const { count } = await supabase
    .from("pipeline_stages")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", session.workspaceId);
  const { error } = await supabase
    .from("pipeline_stages")
    .insert({ workspace_id: session.workspaceId, name: input.data.name, color: input.data.color, position: count ?? 0 });
  if (error) return { error: error.code === "23505" ? "A stage with that name exists." : "Could not add the stage." };
  revalidatePath("/settings");
  revalidatePath("/pipeline");
  return { ok: "Stage added" };
}

export async function deleteStage(form: FormData) {
  const session = await guard();
  if ("error" in session) return;
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return;
  const supabase = await userClient();
  await supabase.from("pipeline_stages").delete().eq("id", id.data);
  revalidatePath("/settings");
  revalidatePath("/pipeline");
}
