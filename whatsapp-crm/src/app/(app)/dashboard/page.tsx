import Link from "next/link";
import { Suspense } from "react";
import { GettingStarted } from "@/components/getting-started";
import { canManage, requireSession } from "@/lib/dal";
import { AU_TIMEZONES, LEAD_SOURCES, LOST_REASONS, PERIODS, label, resolvePeriod } from "@/lib/leads";
import { userClient } from "@/lib/supabase/server";

type SourceRow = { source: string; leads: number; won: number; lost: number; won_value: number };
type StageRow = { name: string; color: string; outcome: string; count: number; value: number };
type TeamRow = { user_id: string; name: string; role: string; replies: number; assigned_open: number; won: number };
type Dashboard = {
  new_leads: number;
  won: number;
  lost: number;
  won_value: number;
  open_leads: number;
  open_value: number;
  avg_first_response_minutes: number | null;
  awaiting_first_reply: number;
  with_consent: number;
  opted_out: number;
  by_source: SourceRow[];
  lost_reasons: { reason: string; count: number }[];
  stages: StageRow[];
  daily: { day: string; leads: number }[];
  team: TeamRow[] | null;
};

const aud = (n: number) => Number(n).toLocaleString("en-AU", { style: "currency", currency: "AUD", maximumFractionDigits: 0 });
const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—");

function minutes(m: number | null): string {
  if (m == null) return "—";
  const n = Number(m);
  if (n < 60) return `${Math.round(n)} min`;
  if (n < 60 * 24) return `${(n / 60).toFixed(1)} h`;
  return `${(n / 60 / 24).toFixed(1)} days`;
}

function Tile({ title, value, note }: { title: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg border bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{title}</p>
      <p className="mt-1 text-2xl font-semibold text-slate-900">{value}</p>
      {note && <p className="mt-1 text-xs text-slate-500">{note}</p>}
    </div>
  );
}

/** One-series horizontal bars: name and value are text; the bar only shows size. */
function Bars({ rows, caption }: { rows: { label: string; value: number; detail?: string }[]; caption: string }) {
  if (rows.length === 0) return <p className="text-sm text-slate-500">No data for this period yet.</p>;
  const max = Math.max(1, ...rows.map((r) => r.value));
  const hasDetail = rows.some((r) => r.detail);
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{caption}</caption>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} className="group" title={`${r.label}: ${r.value}${r.detail ? ` · ${r.detail}` : ""}`}>
            <th scope="row" className="w-36 py-1 pr-2 text-left font-normal text-slate-700">
              {r.label}
            </th>
            <td className="py-1">
              <div className="h-3 rounded-r bg-slate-100">
                <div
                  className="h-3 rounded-r bg-emerald-600 group-hover:bg-emerald-700"
                  style={{ width: `${(r.value / max) * 100}%`, minWidth: r.value > 0 ? 4 : 0 }}
                />
              </div>
            </td>
            <td className="w-12 py-1 pl-2 text-right tabular-nums text-slate-900">{r.value}</td>
            {hasDetail && <td className="w-44 py-1 pl-2 text-right text-xs text-slate-500">{r.detail}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Daily({ rows, from, to, tz }: { rows: { day: string; leads: number }[]; from: Date; to: Date; tz: string }) {
  const counts = new Map(rows.map((r) => [r.day, Number(r.leads)]));
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: tz }); // YYYY-MM-DD
  const days: { day: string; leads: number }[] = [];
  for (let t = from.getTime() + 12 * 3_600_000; t <= to.getTime() + 12 * 3_600_000; t += 86_400_000) {
    const day = fmt.format(new Date(Math.min(t, to.getTime())));
    if (days.at(-1)?.day !== day) days.push({ day, leads: counts.get(day) ?? 0 });
  }
  const peak = Math.max(0, ...days.map((d) => d.leads));
  const nice = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });
  return (
    <figure>
      <div className="flex h-32 items-end gap-0.5 border-b border-slate-300" aria-hidden="true">
        {days.map((d) => (
          <div key={d.day} className="group flex h-full flex-1 items-end" title={`${nice(d.day)}: ${d.leads} new leads`}>
            <div
              className="w-full rounded-t bg-emerald-600 group-hover:bg-emerald-700"
              style={{ height: `${(d.leads / Math.max(1, peak)) * 100}%`, minHeight: d.leads > 0 ? 4 : 0 }}
            />
          </div>
        ))}
      </div>
      <figcaption className="mt-1 flex justify-between text-xs text-slate-500">
        <span>{days[0] && nice(days[0].day)}</span>
        <span>Busiest day: {peak}</span>
        <span>{days.length > 0 && nice(days[days.length - 1].day)}</span>
      </figcaption>
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer text-slate-600">Show as table</summary>
        <table className="mt-1">
          <tbody>
            {days.map((d) => (
              <tr key={d.day}>
                <td className="pr-4">{nice(d.day)}</td>
                <td className="tabular-nums">{d.leads}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

function Section({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  return (
    <section className="rounded-lg border bg-white p-4">
      <h2 className="mb-3 text-sm font-semibold text-slate-900">{title}</h2>
      {children}
      {note && <p className="mt-3 text-xs text-slate-500">{note}</p>}
    </section>
  );
}

type Search = { range?: string; tz?: string };

async function Content({ searchParams }: { searchParams: Promise<Search> }) {
  const session = await requireSession();
  const sp = await searchParams;
  const { period, tz, from, to } = resolvePeriod(sp.range, sp.tz);
  const supabase = await userClient();
  const { data, error } = await supabase.rpc("lead_dashboard", {
    p_workspace: session.workspaceId,
    p_from: from.toISOString(),
    p_to: to.toISOString(),
    p_tz: tz,
  });
  if (error || !data) {
    return <p className="text-sm text-red-600">The dashboard couldn&apos;t load. Refresh to try again.</p>;
  }
  const d = data as Dashboard;
  const closed = Number(d.won) + Number(d.lost);
  const openStages = d.stages.filter((s) => s.outcome === "open");

  return (
    <div className="space-y-4">
      <GettingStarted session={session} />
      <form className="flex flex-wrap items-center gap-2 text-sm" aria-label="Dashboard period">
        {Object.entries(PERIODS).map(([v, l]) => (
          <Link
            key={v}
            href={{ query: { range: v, tz } }}
            aria-current={v === period ? "page" : undefined}
            className={`rounded-md border px-3 py-1 ${
              v === period ? "border-emerald-600 bg-emerald-50 font-medium text-emerald-800" : "bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {l}
          </Link>
        ))}
        <input type="hidden" name="range" value={period} />
        <select name="tz" defaultValue={tz} aria-label="Time zone" className="ml-auto rounded-md border bg-white px-2 py-1">
          {Object.entries(AU_TIMEZONES).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <button className="rounded-md border bg-white px-3 py-1 hover:bg-slate-50">Apply</button>
      </form>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile title="New leads" value={String(d.new_leads)} note={PERIODS[period]} />
        <Tile title="Won" value={String(d.won)} note={`${aud(d.won_value)} · win rate ${pct(Number(d.won), closed)}`} />
        <Tile title="First reply (average)" value={minutes(d.avg_first_response_minutes)} note={`${d.awaiting_first_reply} leads still waiting`} />
        <Tile title="Open pipeline" value={aud(d.open_value)} note={`${d.open_leads} open leads`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="New leads per day">
          <Daily rows={d.daily} from={from} to={to} tz={tz} />
        </Section>

        <Section title="Leads by source" note="Win rate counts leads closed in this period. Set a contact's source in its panel in the inbox.">
          <Bars
            caption="New leads by source"
            rows={d.by_source.map((s) => ({
              label: label(LEAD_SOURCES, s.source, s.source),
              value: Number(s.leads),
              detail: `${s.won} won · ${pct(Number(s.won), Number(s.won) + Number(s.lost))} · ${aud(s.won_value)}`,
            }))}
          />
        </Section>

        <Section title="Pipeline now" note="Leads in each open stage today, with their total deal value.">
          <Bars caption="Open leads by stage" rows={openStages.map((s) => ({ label: s.name, value: Number(s.count), detail: aud(s.value) }))} />
        </Section>

        <Section title="Why leads were lost">
          <Bars
            caption="Lost leads by reason"
            rows={d.lost_reasons.map((r) => ({
              label: r.reason === "not_given" ? "Not recorded" : label(LOST_REASONS, r.reason, r.reason),
              value: Number(r.count),
            }))}
          />
        </Section>
      </div>

      {canManage(session.role) && d.team && (
        <Section
          title="Team"
          note="Work figures only: replies sent, open chats and wins. Tell your team these are tracked; workplace surveillance laws in NSW and the ACT require notice."
        >
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-slate-500">
              <tr>
                <th className="py-1">Person</th>
                <th className="py-1 text-right">Replies sent</th>
                <th className="py-1 text-right">Open chats</th>
                <th className="py-1 text-right">Won</th>
              </tr>
            </thead>
            <tbody>
              {d.team.map((t) => (
                <tr key={t.user_id} className="border-t">
                  <td className="py-1">
                    {t.user_id === session.userId ? "Me" : t.name} <span className="text-xs capitalize text-slate-500">{t.role}</span>
                  </td>
                  <td className="py-1 text-right tabular-nums">{t.replies}</td>
                  <td className="py-1 text-right tabular-nums">{t.assigned_open}</td>
                  <td className="py-1 text-right tabular-nums">{t.won}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      <Section title="Marketing consent (Spam Act 2003)">
        <p className="text-sm text-slate-700">
          <span className="font-semibold">{d.with_consent}</span> contacts can receive promotions ·{" "}
          <span className="font-semibold">{d.opted_out}</span> opted out (STOP).
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Send promotions only to contacts with consent recorded, name your business in every message, and keep STOP working.
          Replying to a customer who messaged you first is not a promotion.
        </p>
      </Section>
    </div>
  );
}

export default function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  return (
    <div className="h-full overflow-y-auto bg-slate-50 p-6">
      <h1 className="mb-4 text-xl font-semibold">Dashboard</h1>
      <Suspense fallback={<p className="text-sm text-slate-500">Loading…</p>}>
        <Content searchParams={searchParams as Promise<Search>} />
      </Suspense>
    </div>
  );
}
