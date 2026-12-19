import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { removeComplimentary, setComplimentary, setPlanPrice } from "@/app/actions/admin";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Logo } from "@/components/brand/logo";
import { inputClass } from "@/components/styles";
import { PLANS, formatAud, type PaidPlan } from "@/lib/billing";
import { getUser } from "@/lib/dal";
import { getPlanPrices } from "@/lib/plan-prices";
import { getPlatformAdmin } from "@/lib/platform-admin";
import { userClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Admin · ReplyBay", robots: { index: false, follow: false } };

type WorkspaceRow = {
  workspace_id: string;
  name: string;
  created_at: string;
  owner_email: string | null;
  members: number;
  plan: string | null;
  status: string | null;
  trial_ends_at: string | null;
  has_subscription: boolean;
  complimentary_plan: PaidPlan | null;
  complimentary_until: string | null;
  complimentary_note: string | null;
};

type Change = { created_at: string; actor_email: string | null; action: string; detail: Record<string, unknown> };

const dateAu = (iso: string) =>
  new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Sydney" }).format(new Date(iso));

const PAID = Object.keys(PLANS) as PaidPlan[];

function statusText(w: WorkspaceRow): string {
  const compActive = w.complimentary_plan && (!w.complimentary_until || Date.parse(w.complimentary_until) > Date.now());
  if (compActive) return `Free ${PLANS[w.complimentary_plan as PaidPlan].name}${w.complimentary_until ? ` to ${dateAu(w.complimentary_until)}` : ""}`;
  if (w.plan === "trial" || !w.plan) {
    return w.trial_ends_at && Date.parse(w.trial_ends_at) > Date.now() ? `Trial to ${dateAu(w.trial_ends_at)}` : "Trial ended";
  }
  return `${PLANS[w.plan as PaidPlan]?.name ?? w.plan} · ${w.status ?? ""}`;
}

async function Prices() {
  const prices = await getPlanPrices();
  return (
    <section className="rounded-2xl border border-white/10 bg-white/5 p-5 backdrop-blur">
      <h2 className="font-display text-lg font-semibold text-white">Monthly prices</h2>
      <p className="mt-1 text-sm text-slate-400">
        GST included. A change applies to <strong className="text-slate-200">new sign-ups only</strong>: existing clients keep the price they signed up at.
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        {PAID.map((p) => (
          <ActionForm key={p} action={setPlanPrice} className="space-y-2 rounded-xl border border-white/10 bg-slate-950/40 p-4">
            <input type="hidden" name="plan" value={p} />
            <p className="text-sm font-medium text-slate-300">{PLANS[p].name}</p>
            <p className="font-display text-2xl font-bold text-white">{formatAud(prices[p])}</p>
            <label className="block text-xs text-slate-400">
              New price (A$)
              <input name="amount" inputMode="decimal" required placeholder={String(prices[p])} className={`${inputClass} mt-1`} />
            </label>
            <SubmitButton>Change price</SubmitButton>
          </ActionForm>
        ))}
      </div>
    </section>
  );
}

function CompForm({ w }: { w: WorkspaceRow }) {
  return (
    <ActionForm action={setComplimentary} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="workspace" value={w.workspace_id} />
      <label className="text-xs text-slate-400">
        Free plan
        <select name="plan" defaultValue={w.complimentary_plan ?? "growth"} className={`${inputClass} mt-1 w-28`}>
          {PAID.map((p) => (
            <option key={p} value={p}>
              {PLANS[p].name}
            </option>
          ))}
        </select>
      </label>
      <label className="text-xs text-slate-400">
        Until (optional)
        <input type="date" name="until" defaultValue={w.complimentary_until?.slice(0, 10) ?? ""} className={`${inputClass} mt-1 w-40`} />
      </label>
      <label className="text-xs text-slate-400">
        Note
        <input name="note" maxLength={200} defaultValue={w.complimentary_note ?? ""} placeholder="e.g. our café" className={`${inputClass} mt-1 w-40`} />
      </label>
      <SubmitButton>Make free</SubmitButton>
    </ActionForm>
  );
}

async function Workspaces() {
  const supabase = await userClient();
  const { data, error } = await supabase.rpc("admin_list_workspaces");
  if (error) return <p className="text-sm text-red-400">Couldn&apos;t load workspaces.</p>;
  const rows = (data ?? []) as WorkspaceRow[];
  return (
    <section className="rounded-2xl border border-white/10 bg-white/5 p-5 backdrop-blur">
      <h2 className="font-display text-lg font-semibold text-white">Workspaces ({rows.length})</h2>
      <p className="mt-1 text-sm text-slate-400">
        Make any workspace free, with or without an end date. It gets the chosen plan&apos;s limits and is never charged. Remove it to go back to the normal trial or plan.
      </p>
      <ul className="mt-4 divide-y divide-white/10">
        {rows.map((w) => (
          <li key={w.workspace_id} className="space-y-2 py-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <p className="font-medium text-white">{w.name}</p>
                <p className="text-xs text-slate-400">
                  {w.owner_email ?? "no owner"} · {w.members} user{w.members === 1 ? "" : "s"} · since {dateAu(w.created_at)}
                  {w.complimentary_note ? ` · ${w.complimentary_note}` : ""}
                </p>
              </div>
              <span className="rounded-full bg-emerald-400/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">{statusText(w)}</span>
            </div>
            {w.has_subscription && !w.complimentary_plan && (
              <p className="text-xs text-amber-300">This workspace pays through Stripe. If you make it free, cancel its subscription in Stripe too, or it keeps being charged.</p>
            )}
            <CompForm w={w} />
            {w.complimentary_plan && (
              <ActionForm action={removeComplimentary}>
                <input type="hidden" name="workspace" value={w.workspace_id} />
                <SubmitButton variant="danger">Remove free plan</SubmitButton>
              </ActionForm>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

async function Changes() {
  const supabase = await userClient();
  const { data } = await supabase.rpc("admin_recent_changes");
  const rows = (data ?? []) as Change[];
  if (rows.length === 0) return null;
  return (
    <section className="rounded-2xl border border-white/10 bg-white/5 p-5">
      <h2 className="font-display text-lg font-semibold text-white">Recent changes</h2>
      <ul className="mt-3 space-y-1 text-xs text-slate-400">
        {rows.map((c) => (
          <li key={`${c.created_at}-${c.action}`}>
            {dateAu(c.created_at)} · {c.actor_email ?? "unknown"} · {c.action}{" "}
            <code className="text-slate-500">{JSON.stringify(c.detail)}</code>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function Admin() {
  if (!(await getUser())) redirect("/login");
  // Anyone else gets a plain 404, so the page's existence isn't advertised.
  if (!(await getPlatformAdmin())) notFound();
  return (
    <div className="space-y-6">
      <Prices />
      <Workspaces />
      <Changes />
    </div>
  );
}

export default function AdminPage() {
  return (
    <div className="min-h-dvh bg-[#050b10] text-slate-200">
      <div className="mx-auto max-w-5xl px-5 py-8">
        <header className="mb-6 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <Logo size={32} />
            <span className="font-display text-lg font-semibold text-white">ReplyBay admin</span>
          </Link>
          <Link href="/inbox" className="text-sm text-slate-400 hover:text-white">
            Back to the app
          </Link>
        </header>
        <Suspense fallback={<p className="text-sm text-slate-400">Loading…</p>}>
          <Admin />
        </Suspense>
      </div>
    </div>
  );
}
