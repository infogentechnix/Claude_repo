import { Suspense } from "react";
import { ConversationList, type ConversationRow } from "@/components/conversation-list";
import { requireSession } from "@/lib/dal";
import { serviceWindow } from "@/lib/rules";
import { userClient } from "@/lib/supabase/server";

type ContactSummary = { name: string | null; wa_id: string; opted_out: boolean; last_inbound_at: string | null };

async function List() {
  const session = await requireSession();
  const supabase = await userClient();
  const { data } = await supabase
    .from("conversations")
    .select(
      "id, status, assigned_to, last_message_at, last_message_preview, unread_count, contacts(name, wa_id, opted_out, last_inbound_at)",
    )
    .eq("workspace_id", session.workspaceId)
    .order("last_message_at", { ascending: false })
    .limit(300);

  const rows: ConversationRow[] = (data ?? []).map((c) => {
    const contact = c.contacts as unknown as ContactSummary;
    return {
      id: c.id,
      name: contact.name || `+${contact.wa_id}`,
      phone: contact.wa_id,
      preview: c.last_message_preview ?? "",
      lastAt: c.last_message_at,
      unread: c.unread_count,
      status: c.status,
      assignedTo: c.assigned_to,
      windowOpen: serviceWindow(contact.last_inbound_at).open,
      optedOut: contact.opted_out,
    };
  });
  return <ConversationList rows={rows} me={session.userId} />;
}

export default function InboxLayout({ children }: LayoutProps<"/inbox">) {
  return (
    <div className="flex h-full">
      <section className="w-80 shrink-0 border-r bg-white">
        <Suspense fallback={<p className="p-4 text-sm text-slate-500">Loading conversations…</p>}>
          <List />
        </Suspense>
      </section>
      <section className="min-w-0 flex-1">{children}</section>
    </div>
  );
}
