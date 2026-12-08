import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptSecret } from "@/lib/crypto";
import { env } from "@/lib/env";
import { sendMessage, WhatsAppApiError, type SendTemplate, type SendText } from "@/lib/whatsapp/client";

// Sending always goes through here: decrypt the token on the server, call
// Meta, then record the result (sent or failed) in the conversation.

async function accountCredentials(admin: SupabaseClient, accountId: string) {
  const { data: acc, error } = await admin
    .from("whatsapp_accounts")
    .select("id, phone_number_id, whatsapp_account_secrets(access_token_enc)")
    .eq("id", accountId)
    .single();
  if (error || !acc) throw new Error("WhatsApp number not found");
  const secret = acc.whatsapp_account_secrets as unknown as { access_token_enc: string } | null;
  if (!secret) throw new Error("WhatsApp number has no token. Reconnect it in Settings.");
  return { phoneNumberId: acc.phone_number_id as string, token: decryptSecret(secret.access_token_enc, acc.id) };
}

export async function sendAndRecord(
  admin: SupabaseClient,
  args: { accountId: string; conversationId: string; message: SendText | SendTemplate; sentBy: string | null; preview: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  let wamid: string | null = null;
  let error: string | null = null;
  try {
    const creds = await accountCredentials(admin, args.accountId);
    ({ wamid } = await sendMessage({ ...creds, graphVersion: env().WHATSAPP_GRAPH_VERSION }, args.message));
  } catch (err) {
    error = err instanceof WhatsAppApiError ? `${err.code ?? err.status}: ${err.message}` : (err as Error).message;
  }
  const { error: dbError } = await admin.rpc("record_outbound", {
    p_conversation_id: args.conversationId,
    p_wamid: wamid,
    p_type: args.message.kind,
    p_body: args.preview,
    p_status: wamid ? "sent" : "failed",
    p_error: error,
    p_sent_by: args.sentBy,
  });
  if (dbError) console.error("record_outbound failed", dbError.message);
  return error ? { ok: false, error } : { ok: true };
}
