"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isPlanLimitError } from "@/lib/billing";
import { CODE_PATTERN, linkSources, newLinkCode, normaliseAuMobile } from "@/lib/capture";
import { requireManager } from "@/lib/dal";
import { keysOf } from "@/lib/leads";
import { clientIp, leadFormLimits, overLimit } from "@/lib/rate-limit";
import { limiterStore } from "@/lib/supabase/limiter";
import { adminClient, userClient } from "@/lib/supabase/server";
import type { ActionState } from "./types";

const linkFields = z
  .object({
    name: z.string().trim().min(1, "Give the link a name, e.g. \"Shop window QR\".").max(80),
    source: z.enum(keysOf(linkSources)),
    sourceDetail: z.string().trim().max(120),
    waNumber: z.string().trim().max(30),
    prefill: z.string().trim().max(250),
    formEnabled: z.boolean(),
    formHeading: z.string().trim().max(120),
    privacyUrl: z.union([z.literal(""), z.url({ protocol: /^https$/ }).max(300)]),
    active: z.boolean(),
  })
  .refine((f) => !f.formEnabled || f.privacyUrl !== "", {
    message: "A lead form needs a link to your privacy policy (Australian Privacy Principle 5).",
  });

function readLink(form: FormData) {
  const get = (k: string) => String(form.get(k) ?? "");
  return linkFields.safeParse({
    name: get("name"),
    source: get("source"),
    sourceDetail: get("sourceDetail"),
    waNumber: get("waNumber"),
    prefill: get("prefill"),
    formEnabled: form.get("formEnabled") === "on",
    formHeading: get("formHeading"),
    privacyUrl: get("privacyUrl"),
    active: form.get("active") !== null ? form.get("active") === "on" : true,
  });
}

function toRow(f: z.infer<typeof linkFields>, waNumber: string) {
  return {
    name: f.name,
    source: f.source,
    source_detail: f.sourceDetail || null,
    wa_number: waNumber,
    prefill: f.prefill,
    form_enabled: f.formEnabled,
    form_heading: f.formHeading || null,
    privacy_url: f.privacyUrl || null,
    active: f.active,
  };
}

const BAD_NUMBER = "Enter your business WhatsApp number, e.g. 0412 345 678 or +61 412 345 678.";

export async function createLeadLink(_: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireManager();
  const f = readLink(form);
  if (!f.success) return { error: f.error.issues[0]?.message ?? "Check the link details." };
  const waNumber = normaliseAuMobile(f.data.waNumber);
  if (!waNumber) return { error: BAD_NUMBER };

  const supabase = await userClient();
  // A code clash is very unlikely (32^6 codes); retry a few times if one happens.
  for (let attempt = 0; attempt < 4; attempt++) {
    const { error } = await supabase
      .from("lead_links")
      .insert({ ...toRow(f.data, waNumber), workspace_id: session.workspaceId, code: newLinkCode() });
    if (!error) {
      revalidatePath("/capture");
      return { ok: "Link created." };
    }
    if (isPlanLimitError(error)) return { error: error.message };
    if (error.code !== "23505") return { error: "Could not create the link." };
  }
  return { error: "Could not create the link. Try again." };
}

export async function updateLeadLink(_: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireManager();
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return { error: "Unknown link." };
  const f = readLink(form);
  if (!f.success) return { error: f.error.issues[0]?.message ?? "Check the link details." };
  const waNumber = normaliseAuMobile(f.data.waNumber);
  if (!waNumber) return { error: BAD_NUMBER };

  const supabase = await userClient();
  const { error } = await supabase
    .from("lead_links")
    .update(toRow(f.data, waNumber))
    .eq("id", id.data)
    .eq("workspace_id", session.workspaceId);
  if (error) return { error: "Could not save the link." };
  revalidatePath("/capture");
  return { ok: "Saved." };
}

export async function deleteLeadLink(form: FormData): Promise<void> {
  const session = await requireManager();
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return;
  const supabase = await userClient();
  // Contacts keep their source; only their link reference is cleared.
  await supabase.from("lead_links").delete().eq("id", id.data).eq("workspace_id", session.workspaceId);
  revalidatePath("/capture");
}

// ---------- Public lead form (no sign-in) ----------

const leadForm = z.object({
  code: z.string().regex(CODE_PATTERN),
  name: z.string().trim().min(1, "Enter your name.").max(120),
  phone: z.string().trim().min(1, "Enter your mobile number.").max(30),
  message: z.string().trim().max(1000),
  consent: z.boolean(),
});

export async function submitLeadForm(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = leadForm.safeParse({
    code: String(form.get("code") ?? ""),
    name: String(form.get("name") ?? ""),
    phone: String(form.get("phone") ?? ""),
    message: String(form.get("message") ?? ""),
    // Unticked by default; only an explicit tick counts as express consent.
    consent: form.get("consent") === "yes",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form." };
  const { code, name, phone, message, consent } = parsed.data;

  // Honeypot: people never see this field, bots fill it. Pretend it worked.
  if (String(form.get("website") ?? "") !== "") redirect(`/f/${code}?sent=1`);

  const waId = normaliseAuMobile(phone);
  if (!waId) return { error: "Enter a mobile number, e.g. 0412 345 678." };

  if (await overLimit(limiterStore(), leadFormLimits(clientIp(await headers()), code))) {
    return { error: "Too many submissions. Please try again later." };
  }

  const { data, error } = await adminClient().rpc("submit_lead_form", {
    p_code: code,
    p_name: name,
    p_wa_id: waId,
    p_message: message,
    p_consent: consent,
  });
  if (error || !data?.ok) {
    return { error: data?.reason === "not_found" ? "This form is no longer open." : "Something went wrong. Please try again." };
  }
  redirect(`/f/${code}?sent=1`);
}
