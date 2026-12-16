import Link from "next/link";
import { Suspense } from "react";
import { createContact, deleteContact } from "@/app/actions/contacts";
import { TemplateForm } from "@/components/composer";
import { ActionForm, SubmitButton } from "@/components/forms";
import { inputClass } from "@/components/styles";
import { canManage, requireSession } from "@/lib/dal";
import { CONSENT_BASES, LEAD_SOURCES, LEAD_STATUSES, canMarket, label } from "@/lib/leads";
import { userClient } from "@/lib/supabase/server";

type Search = { q?: string; tag?: string };

async function Contacts({ searchParams }: { searchParams: Promise<Search> }) {
  const session = await requireSession();
  const { q = "", tag = "" } = await searchParams;
  const supabase = await userClient();

  let query = supabase
    .from("contacts")
    .select("id, name, wa_id, email, tags, opted_out, last_inbound_at, lead_source, lead_status, consent_basis, pipeline_stages(name, color)")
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
          <input name="phone" required placeholder="+61 412 345 678" aria-label="Phone with country code" className={inputClass} />
          <input name="name" placeholder="Name" aria-label="Name" className={inputClass} />
          <input name="tags" placeholder="Tags: vip, lead" aria-label="Tags" className={inputClass} />
          <select name="leadSource" defaultValue="phone" aria-label="Lead source" className={inputClass}>
            {Object.entries(LEAD_SOURCES).map(([v, l]) => (
              <option key={v} value={v}>
                Source: {l}
              </option>
            ))}
          </select>
          <select name="consentBasis" defaultValue="none" aria-label="Marketing consent" className={inputClass}>
            {Object.entries(CONSENT_BASES).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <input
            name="consentMethod"
            maxLength={200}
            placeholder="How consent was given (if any)"
            aria-label="How consent was given"
            className={`${inputClass} sm:col-span-2`}
          />
          <SubmitButton>Add</SubmitButton>
          <p className="text-xs text-slate-500 sm:col-span-4">
            Only add people who gave you their number for this purpose. Record consent before sending any promotion
            (Spam Act 2003).
          </p>
        </ActionForm>
      </details>

      <table className="w-full overflow-hidden rounded-lg border bg-white text-sm">
        <thead className="bg-slate-100 text-left text-xs uppercase text-slate-500">
          <tr>
            <th className="p-2">Name</th>
            <th className="p-2">Number</th>
            <th className="p-2">Stage</th>
            <th className="p-2">Source</th>
            <th className="p-2">Marketing</th>
            <th className="p-2">Tags</th>
            <th className="p-2" />
          </tr>
        </thead>
        <tbody>
          {(contacts ?? []).length === 0 && (
            <tr>
              <td colSpan={7} className="p-4 text-slate-500">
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
                <td className="p-2 text-xs">
                  {label(LEAD_SOURCES, c.lead_source)}
                  {c.lead_status !== "open" && (
                    <span className={`ml-1 font-medium ${c.lead_status === "won" ? "text-emerald-700" : "text-slate-500"}`}>
                      · {label(LEAD_STATUSES, c.lead_status)}
                    </span>
                  )}
                </td>
                <td className="p-2 text-xs">
                  {canMarket(c) ? (
                    <span className="text-emerald-700">Consent ({c.consent_basis})</span>
                  ) : (
                    <span className="text-slate-500">{c.opted_out ? "Opted out" : "No consent"}</span>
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
