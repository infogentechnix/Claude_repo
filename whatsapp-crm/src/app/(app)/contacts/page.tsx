import Link from "next/link";
import { Suspense } from "react";
import { createContact, deleteContact } from "@/app/actions/contacts";
import { TemplateForm } from "@/components/composer";
import { ActionForm, SubmitButton } from "@/components/forms";
import { inputClass } from "@/components/styles";
import { canManage, requireSession } from "@/lib/dal";
import { userClient } from "@/lib/supabase/server";

type Search = { q?: string; tag?: string };

async function Contacts({ searchParams }: { searchParams: Promise<Search> }) {
  const session = await requireSession();
  const { q = "", tag = "" } = await searchParams;
  const supabase = await userClient();

  let query = supabase
    .from("contacts")
    .select("id, name, wa_id, email, tags, opted_out, last_inbound_at, pipeline_stages(name, color)")
    .eq("workspace_id", session.workspaceId)
    .order("created_at", { ascending: false })
    .limit(200);
  // Allowlist: the needle is placed inside a PostgREST filter string, so only
  // characters that can't change the filter's structure are kept.
  const needle = q.trim().slice(0, 60).replace(/[^\p{L}\p{N} @.+-]/gu, "");
  if (needle) query = query.or(`name.ilike.%${needle}%,wa_id.ilike.%${needle}%,email.ilike.%${needle}%`);
  if (tag) query = query.contains("tags", [tag.toLowerCase().slice(0, 40)]);
  const { data: contacts } = await query;

  return (
    <div className="space-y-4">
      <form className="flex gap-2">
        <input name="q" defaultValue={q} placeholder="Search name, number, email" className={inputClass} />
        <input name="tag" defaultValue={tag} placeholder="Tag" className={`${inputClass} max-w-40`} />
        <button className="rounded-md border px-3 text-sm">Filter</button>
      </form>

      <details className="rounded-lg border bg-white p-4">
        <summary className="cursor-pointer text-sm font-medium">Add a contact</summary>
        <ActionForm action={createContact} className="mt-3 grid gap-2 sm:grid-cols-4">
          <input name="phone" required placeholder="+92 300 1234567" className={inputClass} />
          <input name="name" placeholder="Name" className={inputClass} />
          <input name="tags" placeholder="Tags: vip, lead" className={inputClass} />
          <SubmitButton>Add</SubmitButton>
        </ActionForm>
      </details>

      <table className="w-full overflow-hidden rounded-lg border bg-white text-sm">
        <thead className="bg-slate-100 text-left text-xs uppercase text-slate-500">
          <tr>
            <th className="p-2">Name</th>
            <th className="p-2">Number</th>
            <th className="p-2">Stage</th>
            <th className="p-2">Tags</th>
            <th className="p-2" />
          </tr>
        </thead>
        <tbody>
          {(contacts ?? []).length === 0 && (
            <tr>
              <td colSpan={5} className="p-4 text-slate-500">
                No contacts yet. They are created automatically when someone messages your number.
              </td>
            </tr>
          )}
          {(contacts ?? []).map((c) => {
            const stage = c.pipeline_stages as unknown as { name: string; color: string } | null;
            return (
              <tr key={c.id} className="border-t align-top">
                <td className="p-2">
                  {c.name || "—"}
                  {c.opted_out && <span className="ml-1 text-xs text-red-600">STOP</span>}
                </td>
                <td className="p-2 font-mono text-xs">+{c.wa_id}</td>
                <td className="p-2">
                  {stage && (
                    <span className="rounded px-1.5 py-0.5 text-xs text-white" style={{ background: stage.color }}>
                      {stage.name}
                    </span>
                  )}
                </td>
                <td className="p-2">
                  {c.tags.map((t: string) => (
                    <Link key={t} href={`/contacts?tag=${encodeURIComponent(t)}`} className="mr-1 rounded bg-slate-100 px-1.5 text-xs">
                      {t}
                    </Link>
                  ))}
                </td>
                <td className="p-2">
                  {!c.opted_out && (
                    <details>
                      <summary className="cursor-pointer text-xs text-emerald-700">Message</summary>
                      <TemplateForm contactId={c.id} />
                    </details>
                  )}
                  {canManage(session.role) && (
                    <form action={deleteContact}>
                      <input type="hidden" name="id" value={c.id} />
                      <SubmitButton variant="danger">Remove</SubmitButton>
                    </form>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function ContactsPage({ searchParams }: PageProps<"/contacts">) {
  return (
    <div className="h-full overflow-y-auto p-6">
      <h1 className="mb-4 text-xl font-semibold">Contacts</h1>
      <Suspense fallback={<p className="text-sm text-slate-500">Loading…</p>}>
        <Contacts searchParams={searchParams as Promise<Search>} />
      </Suspense>
    </div>
  );
}
