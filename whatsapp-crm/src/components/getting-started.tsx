import Link from "next/link";
import { loadDemoData, removeDemoData } from "@/app/actions/demo";
import { ActionForm, SubmitButton } from "@/components/forms";
import type { Session } from "@/lib/dal";
import { getEntitlement } from "@/lib/entitlement";
import { userClient } from "@/lib/supabase/server";

type Step = { done: boolean; title: string; detail: string; href: string; cta: string };

/** First-run checklist on the dashboard. Hidden once every step is done and no demo data is left. */
export async function GettingStarted({ session }: { session: Session }) {
  const supabase = await userClient();
  const ws = session.workspaceId;
  const [accounts, links, members, ent] = await Promise.all([
    supabase.from("whatsapp_accounts").select("is_demo").eq("workspace_id", ws),
    supabase.from("lead_links").select("id", { count: "exact", head: true }).eq("workspace_id", ws),
    supabase.from("workspace_members").select("user_id", { count: "exact", head: true }).eq("workspace_id", ws),
    getEntitlement(ws),
  ]);
  const hasDemo = (accounts.data ?? []).some((a) => a.is_demo);
  const hasRealNumber = (accounts.data ?? []).some((a) => !a.is_demo);
  const manager = session.role !== "agent";

  const steps: Step[] = [
    {
      done: hasRealNumber,
      title: "Connect your WhatsApp Business number",
      detail: "Customers' messages then arrive in your shared Inbox.",
      href: "/settings",
      cta: "Connect",
    },
    {
      done: (links.count ?? 0) > 0,
      title: "Create a lead link or QR code",
      detail: "Put it on your website, ads or shop counter and see which ones bring leads.",
      href: "/capture",
      cta: "Create link",
    },
    {
      done: (members.count ?? 0) > 1,
      title: "Invite your team",
      detail: "Share the Inbox and assign chats to each other.",
      href: "/settings",
      cta: "Invite",
    },
    {
      done: Boolean(ent?.has_subscription),
      title: "Choose a plan",
      detail: "Keep going after your free trial. Prices include GST.",
      href: "/billing",
      cta: "See plans",
    },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  if (doneCount === steps.length && !hasDemo) return null;

  return (
    <section aria-labelledby="getting-started" className="rounded-lg border border-emerald-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="getting-started" className="font-medium">
          Getting started
        </h2>
        <p className="text-xs text-slate-500">
          {doneCount} of {steps.length} done
        </p>
      </div>

      <div className="mt-3 rounded-md bg-emerald-50 p-3 text-sm">
        {hasDemo ? (
          <>
            <p className="text-emerald-900">
              <strong>Demo data is loaded.</strong> The leads tagged <em>demo</em> and their chats are made up, and replies to
              them are never sent. Remove them when you are ready to go live.
            </p>
            {manager && (
              <ActionForm action={removeDemoData} className="mt-2 space-y-1">
                <SubmitButton variant="ghost">Remove demo data</SubmitButton>
              </ActionForm>
            )}
          </>
        ) : (
          <>
            <p className="text-emerald-900">
              <strong>Want to look around first?</strong> Load 10 sample leads with WhatsApp chats, a pipeline and dashboard
              figures. Nothing is sent to anyone, and you can remove it all in one click.
            </p>
            {manager ? (
              <ActionForm action={loadDemoData} className="mt-2 space-y-1">
                <SubmitButton>Load demo data</SubmitButton>
              </ActionForm>
            ) : (
              <p className="mt-1 text-xs text-slate-600">Ask your workspace owner to load demo data.</p>
            )}
          </>
        )}
      </div>

      <ol className="mt-3 divide-y text-sm">
        {steps.map((s) => (
          <li key={s.title} className="flex items-center gap-3 py-2">
            <span
              aria-hidden
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs ${
                s.done ? "bg-emerald-600 text-white" : "border border-slate-300 text-transparent"
              }`}
            >
              ✓
            </span>
            <div className="min-w-0 flex-1">
              <p className={s.done ? "text-slate-500 line-through" : "font-medium"}>
                {s.title}
                <span className="sr-only">{s.done ? " (done)" : " (to do)"}</span>
              </p>
              {!s.done && <p className="text-xs text-slate-500">{s.detail}</p>}
            </div>
            {!s.done && manager && (
              <Link href={s.href} className="rounded-md border border-slate-300 px-2 py-1 text-xs font-medium hover:bg-slate-50">
                {s.cta}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
