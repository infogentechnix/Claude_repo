import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { processEvents, type IngestStore } from "@/lib/ingest";
import { sendAndRecord } from "@/lib/messaging";
import { adminClient } from "@/lib/supabase/server";
import { parseWebhook } from "@/lib/whatsapp/parse";
import { safeEqual, verifyMetaSignature } from "@/lib/whatsapp/signature";

const MAX_BODY_BYTES = 1_000_000;

// Meta calls this once with a challenge when you save the webhook.
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const token = p.get("hub.verify_token") ?? "";
  if (p.get("hub.mode") === "subscribe" && safeEqual(token, env().WHATSAPP_VERIFY_TOKEN)) {
    return new NextResponse(p.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

// Meta posts every inbound message and delivery receipt here.
export async function POST(request: NextRequest) {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) return new NextResponse("Too large", { status: 413 });

  const raw = Buffer.from(await request.arrayBuffer());
  if (raw.length > MAX_BODY_BYTES) return new NextResponse("Too large", { status: 413 });
  if (!verifyMetaSignature(raw, request.headers.get("x-hub-signature-256"), env().META_APP_SECRET)) {
    return new NextResponse("Invalid signature", { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw.toString("utf8"));
  } catch {
    return new NextResponse("Bad JSON", { status: 400 });
  }

  const admin = adminClient();
  const store: IngestStore = {
    async ingestInbound(m, opt) {
      const { data, error } = await admin.rpc("ingest_inbound", {
        p_phone_number_id: m.phoneNumberId,
        p_wa_id: m.waId,
        p_profile_name: m.profileName,
        p_wamid: m.wamid,
        p_type: m.type,
        p_body: m.body,
        p_sent_at: m.sentAt.toISOString(),
        p_opt: opt,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    async applyStatus(wamid, status, error) {
      const { error: e } = await admin.rpc("apply_status", { p_wamid: wamid, p_status: status, p_error: error });
      if (e) throw new Error(e.message);
    },
    async autoReplies(workspaceId) {
      const { data } = await admin
        .from("auto_replies")
        .select("keyword, match_type, reply, active")
        .eq("workspace_id", workspaceId)
        .eq("active", true);
      return data ?? [];
    },
  };

  const summary = await processEvents(parseWebhook(payload), store, async ({ accountId, conversationId, to, body }) => {
    await sendAndRecord(admin, { accountId, conversationId, message: { kind: "text", to, body }, sentBy: null, preview: body });
  });
  // Always 200 once the signature is valid, so Meta does not retry events we
  // already stored; per-event failures are logged.
  return NextResponse.json({ received: true, ...summary });
}
