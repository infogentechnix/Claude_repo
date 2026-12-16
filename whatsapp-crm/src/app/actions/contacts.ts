"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { canManage, requireSession } from "@/lib/dal";
import { CONSENT_BASES, LEAD_SOURCES, LEAD_STATUSES, LOST_REASONS, keysOf } from "@/lib/leads";
import { parseTags, toWaId } from "@/lib/rules";
import { userClient } from "@/lib/supabase/server";
import type { ActionState } from "./types";

const fields = z.object({
  name: z.string().trim().max(120).optional(),
  email: z.union([z.email().max(254), z.literal("")]).optional(),
  tags: z.string().max(1000).optional(),
  stageId: z.union([z.uuid(), z.literal("")]).optional(),
  dealValue: z.union([z.coerce.number().min(0).max(9_999_999_999), z.literal("")]).optional(),
  notes: z.string().max(5000).optional(),
  leadSource: z.enum(keysOf(LEAD_SOURCES)).optional(),
  leadSourceDetail: z.string().trim().max(120).optional(),
  leadStatus: z.enum(keysOf(LEAD_STATUSES)).optional(),
  lostReason: z.union([z.enum(keysOf(LOST_REASONS)), z.literal("")]).optional(),
  consentBasis: z.enum(keysOf(CONSENT_BASES)).optional(),
  consentMethod: z.string().trim().max(200).optional(),
});

function readFields(form: FormData) {
  const get = (k: string) => (form.has(k) ? String(form.get(k)) : undefined);
  return fields.safeParse({
    name: get("name"),
    email: get("email"),
    tags: get("tags"),
    stageId: get("stageId"),
    dealValue: get("dealValue"),
    notes: get("notes"),
    leadSource: get("leadSource"),
    leadSourceDetail: get("leadSourceDetail"),
    leadStatus: get("leadStatus"),
    lostReason: get("lostReason"),
    consentBasis: get("consentBasis"),
    consentMethod: get("consentMethod"),
  });
}

function toRow(f: z.infer<typeof fields>) {
  const row: Record<string, unknown> = {};
  if (f.name !== undefined) row.name = f.name || null;
  if (f.email !== undefined) row.email = f.email || null;
  if (f.tags !== undefined) row.tags = parseTags(f.tags);
  if (f.stageId !== undefined) row.stage_id = f.stageId || null;
  if (f.dealValue !== undefined) row.deal_value = f.dealValue === "" ? null : f.dealValue;
  if (f.notes !== undefined) row.notes = f.notes || null;
  if (f.leadSource !== undefined) row.lead_source = f.leadSource;
  if (f.leadSourceDetail !== undefined) row.lead_source_detail = f.leadSourceDetail || null;
  if (f.leadStatus !== undefined) row.lead_status = f.leadStatus;
  if (f.lostReason !== undefined) row.lost_reason = f.leadStatus === "lost" ? f.lostReason || null : null;
  if (f.consentBasis !== undefined) row.consent_basis = f.consentBasis;
  if (f.consentMethod !== undefined) row.consent_method = f.consentBasis === "none" ? null : f.consentMethod || null;
  return row;
}

/** Spam Act: consent is only valid with a record of how it was given. */
function consentProblem(f: z.infer<typeof fields>): string | null {
  if (f.consentBasis && f.consentBasis !== "none" && !f.consentMethod) {
    return "Say how consent was given (e.g. \"ticked the box on our website form\").";
  }
  return null;
}

function saveError(error: { code?: string; message: string }): string {
  // P0001 is raised by the database when consent is recorded for a contact who said STOP.
  if (error.code === "P0001") return "This contact has opted out (STOP). Consent can't be recorded until they opt back in.";
  return "Could not save the contact.";
}

export async function createContact(_: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireSession();
  const waId = toWaId(String(form.get("phone") ?? ""));
  if (!waId) return { error: "Enter the phone number with country code, e.g. +92 300 1234567." };
  const f = readFields(form);
  if (!f.success) return { error: f.error.issues[0]?.message ?? "Invalid contact" };
  const problem = consentProblem(f.data);
  if (problem) return { error: problem };
  const supabase = await userClient();
  const { error } = await supabase.from("contacts").insert({ workspace_id: session.workspaceId, wa_id: waId, ...toRow(f.data) });
  if (error) return { error: error.code === "23505" ? "That number is already a contact." : saveError(error) };
  revalidatePath("/contacts");
  return { ok: "Contact added" };
}

export async function updateContact(_: ActionState, form: FormData): Promise<ActionState> {
  await requireSession();
  const id = z.uuid().safeParse(form.get("id"));
  const f = readFields(form);
  if (!id.success || !f.success) return { error: "Invalid contact" };
  const problem = consentProblem(f.data);
  if (problem) return { error: problem };
  const supabase = await userClient();
  const { error } = await supabase.from("contacts").update(toRow(f.data)).eq("id", id.data);
  if (error) return { error: saveError(error) };
  revalidatePath("/dashboard");
  revalidatePath("/contacts");
  revalidatePath("/pipeline");
  revalidatePath("/inbox", "layout");
  return { ok: "Saved" };
}

export async function moveContactStage(form: FormData) {
  await requireSession();
  const input = z
    .object({ id: z.uuid(), stageId: z.union([z.uuid(), z.literal("")]) })
    .safeParse({ id: form.get("id"), stageId: form.get("stageId") });
  if (!input.success) return;
  const supabase = await userClient();
  await supabase.from("contacts").update({ stage_id: input.data.stageId || null }).eq("id", input.data.id);
  revalidatePath("/pipeline");
  revalidatePath("/dashboard");
}

export async function deleteContact(form: FormData) {
  const session = await requireSession();
  if (!canManage(session.role)) return;
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return;
  const supabase = await userClient();
  await supabase.from("contacts").delete().eq("id", id.data);
  revalidatePath("/contacts");
}
