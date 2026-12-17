import { headers } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import {
  addAutoReply,
  addMember,
  addStage,
  connectNumber,
  deleteAutoReply,
  deleteStage,
  removeMember,
  removeNumber,
  toggleAutoReply,
} from "@/app/actions/settings";
import { ActionForm, SubmitButton } from "@/components/forms";
import { inputClass } from "@/components/styles";
import { canManage, requireSession } from "@/lib/dal";
import { userClient } from "@/lib/supabase/server";

function Section({ title, children, hint }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-lg border bg-white p-5">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {hint && <p className="text-sm text-slate-500">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

async function Settings() {
  const session = await requireSession();
  const manager = canManage(session.role);
  const supabase = await userClient();
  const h = await headers();
  const webhookUrl = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}/api/whatsapp/webhook`;

  const [{ data: numbers }, { data: members }, { data: replies }, { data: stages }] = await Promise.all([
    supabase
      .from("whatsapp_accounts")
      .select("id, display_phone, phone_number_id, label")
      .eq("workspace_id", session.workspaceId)
      .eq("is_demo", false),
    supabase.from("workspace_members").select("user_id, role, display_name").eq("workspace_id", session.workspaceId),
    supabase.from("auto_replies").select("id, keyword, match_type, reply, active").eq("workspace_id", session.workspaceId).order("keyword"),
    supabase.from("pipeline_stages").select("id, name, color").eq("workspace_id", session.workspaceId).order("position"),
  ]);

  return (
    <div className="max-w-3xl space-y-6">
      {!manager && <p className="rounded bg-amber-50 p-3 text-sm text-amber-800">Only owners and admins can change settings.</p>}

      <Section title="Your account" hint={`Signed in as ${session.email}.`}>
        <Link href="/reset-password" className="text-sm font-medium text-emerald-700 underline underline-offset-4">
          Change password
        </Link>
      </Section>

      <Section title="WhatsApp numbers" hint="Tokens are checked with Meta, then stored encrypted; nobody can read them back.">
        <ul className="divide-y text-sm">
          {(numbers ?? []).map((n) => (
            <li key={n.id} className="flex items-center justify-between py-2">
              <span>
                {n.display_phone || n.phone_number_id} {n.label && <span className="text-slate-500">· {n.label}</span>}
              </span>
              {manager && (
                <form action={removeNumber}>
                  <input type="hidden" name="id" value={n.id} />
                  <SubmitButton variant="danger">Disconnect</SubmitButton>
                </form>
              )}
            </li>
          ))}
          {(numbers ?? []).length === 0 && <li className="py-2 text-slate-500">No number connected yet.</li>}
        </ul>
        <div className="rounded bg-slate-50 p-3 text-xs text-slate-600">
          In Meta&apos;s app dashboard (WhatsApp → Configuration) set the callback URL to{" "}
          <code className="select-all font-mono">{webhookUrl}</code>, the verify token to your <code>WHATSAPP_VERIFY_TOKEN</code>, and
          subscribe to the <code>messages</code> field.
        </div>
        {manager && (
          <ActionForm action={connectNumber} className="grid gap-2 sm:grid-cols-2">
            <input name="phoneNumberId" required placeholder="Phone number ID" className={inputClass} />
            <input name="wabaId" required placeholder="WhatsApp Business Account ID" className={inputClass} />
            <input name="token" type="password" required placeholder="Permanent System User token" autoComplete="off" className={inputClass} />
            <input name="label" placeholder="Label (e.g. Sales)" className={inputClass} />
            <div>
              <SubmitButton>Verify &amp; connect</SubmitButton>
            </div>
          </ActionForm>
        )}
      </Section>

      <Section title="Team" hint="Owners manage admins; admins can add agents. Agents can't change settings or delete contacts.">
        <ul className="divide-y text-sm">
          {(members ?? []).map((m) => (
            <li key={m.user_id} className="flex items-center justify-between py-2">
              <span>
                {m.user_id === session.userId ? `You (${session.email})` : m.display_name || m.user_id.slice(0, 8)}{" "}
                <span className="capitalize text-slate-500">· {m.role}</span>
              </span>
              {manager && m.role !== "owner" && m.user_id !== session.userId && (
                <form action={removeMember}>
                  <input type="hidden" name="userId" value={m.user_id} />
                  <SubmitButton variant="danger">Remove</SubmitButton>
                </form>
              )}
            </li>
          ))}
        </ul>
        {manager && (
          <ActionForm action={addMember} className="flex flex-wrap gap-2">
            <input name="email" type="email" required placeholder="teammate@company.com" className={`${inputClass} max-w-xs`} />
            <select name="role" className={`${inputClass} max-w-32`} defaultValue="agent">
              <option value="agent">Agent</option>
              {session.role === "owner" && <option value="admin">Admin</option>}
            </select>
            <SubmitButton>Add / invite</SubmitButton>
          </ActionForm>
        )}
      </Section>

      <Section title="Auto-replies" hint="Answers common questions instantly. STOP / START are handled automatically and always win.">
        <ul className="divide-y text-sm">
          {(replies ?? []).map((r) => (
            <li key={r.id} className="flex items-start justify-between gap-3 py-2">
              <div className={r.active ? "" : "opacity-50"}>
                <p className="font-medium">
                  {r.keyword} <span className="text-xs font-normal text-slate-500">({r.match_type})</span>
                </p>
                <p className="whitespace-pre-wrap text-slate-600">{r.reply}</p>
              </div>
              {manager && (
                <div className="flex shrink-0 gap-1">
                  <form action={toggleAutoReply}>
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="active" value={String(!r.active)} />
                    <SubmitButton variant="ghost">{r.active ? "Pause" : "Enable"}</SubmitButton>
                  </form>
                  <form action={deleteAutoReply}>
                    <input type="hidden" name="id" value={r.id} />
                    <SubmitButton variant="danger">Remove</SubmitButton>
                  </form>
                </div>
              )}
            </li>
          ))}
        </ul>
        {manager && (
          <ActionForm action={addAutoReply} className="grid gap-2 sm:grid-cols-[1fr_auto]">
            <input name="keyword" required placeholder="Keyword, e.g. price" className={inputClass} />
            <select name="matchType" className={inputClass} defaultValue="contains">
              <option value="contains">Message contains word</option>
              <option value="exact">Message is exactly</option>
            </select>
            <textarea name="reply" required rows={2} placeholder="Reply text" className={`${inputClass} sm:col-span-2`} />
            <div>
              <SubmitButton>Add auto-reply</SubmitButton>
            </div>
          </ActionForm>
        )}
      </Section>

      <Section title="Pipeline stages">
        <ul className="flex flex-wrap gap-2 text-sm">
          {(stages ?? []).map((s) => (
            <li key={s.id} className="flex items-center gap-1 rounded border px-2 py-1">
              <span className="h-3 w-3 rounded-full" style={{ background: s.color }} />
              {s.name}
              {manager && (
                <form action={deleteStage}>
                  <input type="hidden" name="id" value={s.id} />
                  <button className="text-xs text-red-600" aria-label={`Remove ${s.name}`}>
                    ×
                  </button>
                </form>
              )}
            </li>
          ))}
        </ul>
        {manager && (
          <ActionForm action={addStage} className="flex gap-2">
            <input name="name" required placeholder="Stage name" className={`${inputClass} max-w-xs`} />
            <input name="color" type="color" defaultValue="#64748b" aria-label="Colour" className="h-9 w-12 rounded border" />
            <SubmitButton>Add stage</SubmitButton>
          </ActionForm>
        )}
      </Section>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <div className="h-full overflow-y-auto p-6">
      <h1 className="mb-4 text-xl font-semibold">Settings</h1>
      <Suspense fallback={<p className="text-sm text-slate-500">Loading…</p>}>
        <Settings />
      </Suspense>
    </div>
  );
}
