import { notFound } from "next/navigation";
import { Suspense } from "react";
import { updateContact } from "@/app/actions/contacts";
import { updateConversation } from "@/app/actions/inbox";
import { Composer } from "@/components/composer";
import { ActionForm, AutoSubmitSelect, SubmitButton } from "@/components/forms";
import { inputClass } from "@/components/styles";
import { MarkRead, Time } from "@/components/live";
import { requireSession } from "@/lib/dal";
import { CONSENT_BASES, LEAD_SOURCES, LEAD_STATUSES, LOST_REASONS, canMarket } from "@/lib/leads";
import { formatTimeLeft, serviceWindow } from "@/lib/rules";
import { userClient } from "@/lib/supabase/server";

type Contact = {
  id: string;
  name: string | null;
  wa_id: string;
  email: string | null;
  tags: string[];
  stage_id: string | null;
  deal_value: number | null;
  notes: string | null;
  opted_out: boolean;
  last_inbound_at: string | null;
  lead_source: string;
  lead_source_detail: string | null;
  lead_status: string;
  lost_reason: string | null;
  consent_basis: string;
  consent_method: string | null;
  consent_at: string | null;
  is_demo: boolean;
};

type Member = { user_id: string; display_name: string | null; role: string };

const STATUS_ICON: Record<string, string> = { queued: "🕓", sent: "✓", delivered: "✓✓", read: "✓✓", failed: "⚠" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Conversation({ id }: { id: string }) {
  const session = await requireSession();
  const supabase = await userClient();
  const { data: conv } = await supabase
    .from("conversations")
    .select(
      "id, status, assigned_to, unread_count, contacts(id, name, wa_id, email, tags, stage_id, deal_value, notes, opted_out, last_inbound_at, lead_source, lead_source_detail, lead_status, lost_reason, consent_basis, consent_method, consent_at, is_demo)",
    )
    .eq("id", id)
    .maybeSingle();
  if (!conv) notFound();
  const contact = conv.contacts as unknown as Contact;

  const [{ data: messages }, { data: members }, { data: stages }] = await Promise.all([
    supabase
      .from("messages")
      .select("id, direction, type, body, status, error, created_at")
      .eq("conversation_id", id)
      .order("created_at")
      .limit(500),
    supabase.from("workspace_members").select("user_id, display_name, role").eq("workspace_id", session.workspaceId),
    supabase.from("pipeline_stages").select("id, name").eq("workspace_id", session.workspaceId).order("position"),
  ]);
  const replyWindow = serviceWindow(contact.last_inbound_at);
  const memberLabel = (m: Member) =>
    m.user_id === session.userId ? "Me" : m.display_name || `${m.role} ${m.user_id.slice(0, 4)}`;

  return (
    <div className="flex h-full">
      <MarkRead conversationId={id} unread={conv.unread_count} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b bg-white px-4 py-2">
          <div>
            <p className="font-medium">
              {contact.name || `+${contact.wa_id}`}
              {contact.is_demo && (
                <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-normal text-amber-800">
                  Demo chat: replies are not sent
                </span>
              )}
            </p>
            <p className="text-xs text-slate-500">+{contact.wa_id}</p>
          </div>
          <div className="flex gap-2 text-sm">
            <form action={updateConversation}>
              <input type="hidden" name="id" value={id} />
              <AutoSubmitSelect name="status" defaultValue={conv.status} aria-label="Status" className="rounded border px-2 py-1">
                <option value="open">Open</option>
                <option value="pending">Pending</option>
                <option value="closed">Closed</option>
              </AutoSubmitSelect>
            </form>
            <form action={updateConversation}>
              <input type="hidden" name="id" value={id} />
              <AutoSubmitSelect
                name="assignedTo"
                defaultValue={conv.assigned_to ?? ""}
                aria-label="Assignee"
                className="rounded border px-2 py-1"
              >
                <option value="">Unassigned</option>
                {(members ?? []).map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {memberLabel(m)}
                  </option>
                ))}
              </AutoSubmitSelect>
            </form>
          </div>
        </header>
        <ol className="flex-1 space-y-2 overflow-y-auto bg-[#efeae2] p-4">
          {(messages ?? []).map((m) => {
            const out = m.direction === "out";
            const tick = m.status === "read" ? "text-sky-600" : m.status === "failed" ? "text-red-600" : "";
            return (
              <li key={m.id} className={`flex ${out ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[75%] rounded-lg px-3 py-1.5 text-sm shadow-sm ${out ? "bg-[#d9fdd3]" : "bg-white"}`}>
                  <p className="whitespace-pre-wrap break-words">{m.body}</p>
                  <p className="mt-0.5 text-right text-[10px] text-slate-500">
                    <Time iso={m.created_at} mode="time" /> {out && <span className={tick}>{STATUS_ICON[m.status]}</span>}
                  </p>
                  {m.status === "failed" && m.error && <p className="text-[11px] text-red-600">{m.error}</p>}
                </div>
              </li>
            );
          })}
        </ol>
        <Composer
          conversationId={id}
          contactId={contact.id}
          windowOpen={replyWindow.open}
          windowLabel={formatTimeLeft(replyWindow.msLeft)}
          optedOut={contact.opted_out}
        />
      </div>
      <aside className="hidden w-72 shrink-0 overflow-y-auto border-l bg-white p-4 lg:block">
        <h2 className="mb-3 text-sm font-semibold">Contact</h2>
        <ActionForm action={updateContact} className="space-y-2 text-sm">
          <input type="hidden" name="id" value={contact.id} />
          <label className="block">
            Name
            <input name="name" defaultValue={contact.name ?? ""} className={inputClass} />
          </label>
          <label className="block">
            Email
            <input name="email" type="email" defaultValue={contact.email ?? ""} className={inputClass} />
          </label>
          <label className="block">
            Tags
            <input name="tags" defaultValue={contact.tags.join(", ")} placeholder="vip, lead" className={inputClass} />
          </label>
          <label className="block">
            Stage
            <select name="stageId" defaultValue={contact.stage_id ?? ""} className={inputClass}>
              <option value="">—</option>
              {(stages ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            Deal value
            <input name="dealValue" type="number" min="0" step="0.01" defaultValue={contact.deal_value ?? ""} className={inputClass} />
          </label>
          <label className="block">
            Notes
            <textarea name="notes" rows={4} defaultValue={contact.notes ?? ""} className={inputClass} />
            <span className="text-xs text-slate-500">
              Don&apos;t record health, religion, ethnicity or other sensitive details (Privacy Act).
            </span>
          </label>

          <h3 className="pt-3 text-sm font-semibold">Lead</h3>
          <label className="block">
            Source
            <select name="leadSource" defaultValue={contact.lead_source} className={inputClass}>
              {Object.entries(LEAD_SOURCES).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            Campaign or detail
            <input
              name="leadSourceDetail"
              maxLength={120}
              defaultValue={contact.lead_source_detail ?? ""}
              placeholder="e.g. Spring sale ad, shop flyer"
              className={inputClass}
            />
          </label>
          <label className="block">
            Outcome
            <select name="leadStatus" defaultValue={contact.lead_status} className={inputClass}>
              {Object.entries(LEAD_STATUSES).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            Reason lost
            <select name="lostReason" defaultValue={contact.lost_reason ?? ""} className={inputClass}>
              <option value="">— (only used when Lost)</option>
              {Object.entries(LOST_REASONS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>

          <h3 className="pt-3 text-sm font-semibold">Marketing consent</h3>
          {contact.opted_out ? (
            <p className="rounded bg-red-50 p-2 text-xs text-red-700">
              Opted out (STOP). Don&apos;t send marketing. Consent can only be recorded again after they reply START.
            </p>
          ) : (
            <>
              <label className="block">
                Basis
                <select name="consentBasis" defaultValue={contact.consent_basis} className={inputClass}>
                  {Object.entries(CONSENT_BASES).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                How it was given
                <input
                  name="consentMethod"
                  maxLength={200}
                  defaultValue={contact.consent_method ?? ""}
                  placeholder="e.g. ticked the box on our website form"
                  className={inputClass}
                />
              </label>
              <p className="text-xs text-slate-500">
                {canMarket(contact)
                  ? `Recorded ${contact.consent_at ? new Date(contact.consent_at).toLocaleDateString("en-AU") : ""}. Marketing allowed; every message must still offer STOP.`
                  : "No consent: send replies and service messages only, not promotions (Spam Act 2003)."}
              </p>
            </>
          )}
          <SubmitButton>Save</SubmitButton>
        </ActionForm>
      </aside>
    </div>
  );
}

async function Resolve({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  return <Conversation id={id} />;
}

export default function ConversationPage({ params }: PageProps<"/inbox/[id]">) {
  return (
    <Suspense fallback={<p className="p-4 text-sm text-slate-500">Loading…</p>}>
      <Resolve params={params} />
    </Suspense>
  );
}
