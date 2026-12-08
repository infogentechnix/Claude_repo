import { matchAutoReply, optKeyword, type AutoReplyRule } from "@/lib/rules";
import type { InboundMessage, WebhookEvent } from "@/lib/whatsapp/parse";

// Turns webhook events into stored messages plus automatic replies.
// Kept free of Supabase/Next imports so the logic is unit-tested with fakes.

export type IngestResult = {
  ok: boolean;
  reason?: string;
  inserted?: boolean;
  workspace_id?: string;
  account_id?: string;
  conversation_id?: string;
  opted_out?: boolean;
};

export interface IngestStore {
  ingestInbound(m: InboundMessage, opt: "out" | "in" | null): Promise<IngestResult>;
  applyStatus(wamid: string, status: string, error: string | null): Promise<void>;
  autoReplies(workspaceId: string): Promise<AutoReplyRule[]>;
}

export type Reply = (args: { accountId: string; conversationId: string; to: string; body: string }) => Promise<void>;

export const OPT_OUT_REPLY = "You have been unsubscribed and won't receive further messages. Reply START to subscribe again.";
export const OPT_IN_REPLY = "You're subscribed again. Reply STOP at any time to unsubscribe.";

export async function processEvents(events: WebhookEvent[], store: IngestStore, reply: Reply) {
  const summary = { messages: 0, duplicates: 0, statuses: 0, replies: 0, errors: 0 };
  for (const event of events) {
    try {
      if (event.kind === "status") {
        await store.applyStatus(event.wamid, event.status, event.error);
        summary.statuses++;
        continue;
      }
      const opt = event.type === "text" ? optKeyword(event.body) : null;
      const result = await store.ingestInbound(event, opt);
      if (!result.ok || !result.conversation_id || !result.account_id || !result.workspace_id) continue;
      if (!result.inserted) {
        summary.duplicates++; // Meta retry: already handled, never reply twice
        continue;
      }
      summary.messages++;
      const target = { accountId: result.account_id, conversationId: result.conversation_id, to: event.waId };

      if (opt === "out") {
        await reply({ ...target, body: OPT_OUT_REPLY });
        summary.replies++;
      } else if (opt === "in") {
        await reply({ ...target, body: OPT_IN_REPLY });
        summary.replies++;
      } else if (!result.opted_out && event.type === "text") {
        const rule = matchAutoReply(event.body, await store.autoReplies(result.workspace_id));
        if (rule) {
          await reply({ ...target, body: rule.reply });
          summary.replies++;
        }
      }
    } catch (err) {
      summary.errors++;
      console.error("webhook event failed", { kind: event.kind, wamid: event.wamid, error: (err as Error).message });
    }
  }
  return summary;
}
