import { Suspense } from "react";
import { moveContactStage } from "@/app/actions/contacts";
import { AutoSubmitSelect } from "@/components/forms";
import { requireSession } from "@/lib/dal";
import { userClient } from "@/lib/supabase/server";

type Card = { id: string; name: string | null; wa_id: string; deal_value: number | null; tags: string[]; stage_id: string | null };

const money = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 0 });

async function Board() {
  const session = await requireSession();
  const supabase = await userClient();
  const [{ data: stages }, { data: contacts }] = await Promise.all([
    supabase.from("pipeline_stages").select("id, name, color").eq("workspace_id", session.workspaceId).order("position"),
    supabase
      .from("contacts")
      .select("id, name, wa_id, deal_value, tags, stage_id")
      .eq("workspace_id", session.workspaceId)
      .not("stage_id", "is", null)
      .order("updated_at", { ascending: false })
      .limit(1000),
  ]);
  const cards = (contacts ?? []) as Card[];

  return (
    <div className="flex h-full gap-3 overflow-x-auto pb-2">
      {(stages ?? []).map((s) => {
        const inStage = cards.filter((c) => c.stage_id === s.id);
        const total = inStage.reduce((sum, c) => sum + Number(c.deal_value ?? 0), 0);
        return (
          <section key={s.id} className="flex w-64 shrink-0 flex-col rounded-lg bg-slate-100">
            <header className="border-b-4 p-3" style={{ borderColor: s.color }}>
              <p className="text-sm font-semibold">{s.name}</p>
              <p className="text-xs text-slate-500">
                {inStage.length} · {money(total)}
              </p>
            </header>
            <ul className="flex-1 space-y-2 overflow-y-auto p-2">
              {inStage.map((c) => (
                <li key={c.id} className="rounded-md bg-white p-2 text-sm shadow-sm">
                  <p className="font-medium">{c.name || `+${c.wa_id}`}</p>
                  {c.deal_value != null && <p className="text-xs text-slate-600">{money(Number(c.deal_value))}</p>}
                  <p className="text-xs text-slate-400">{c.tags.join(", ")}</p>
                  <form action={moveContactStage} className="mt-1">
                    <input type="hidden" name="id" value={c.id} />
                    <AutoSubmitSelect name="stageId" defaultValue={s.id} aria-label="Move to stage" className="w-full rounded border text-xs">
                      {(stages ?? []).map((o) => (
                        <option key={o.id} value={o.id}>
                          → {o.name}
                        </option>
                      ))}
                      <option value="">Remove from pipeline</option>
                    </AutoSubmitSelect>
                  </form>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

export default function PipelinePage() {
  return (
    <div className="flex h-full flex-col p-6">
      <h1 className="mb-1 text-xl font-semibold">Pipeline</h1>
      <p className="mb-4 text-sm text-slate-500">Set a contact&apos;s stage from the inbox or the contact panel to add it here.</p>
      <div className="min-h-0 flex-1">
        <Suspense fallback={<p className="text-sm text-slate-500">Loading…</p>}>
          <Board />
        </Suspense>
      </div>
    </div>
  );
}
