import Link from "next/link";
import { Wordmark } from "@/components/brand/logo";
import { Suspense } from "react";
import { signOut } from "@/app/actions/auth";
import { LiveRefresh } from "@/components/live";
import { trialDaysLeft } from "@/lib/billing";
import { requireSession } from "@/lib/dal";
import { getEntitlement } from "@/lib/entitlement";
import { getPlatformAdmin } from "@/lib/platform-admin";

const NAV = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/inbox", label: "Inbox" },
  { href: "/contacts", label: "Contacts" },
  { href: "/capture", label: "Lead capture" },
  { href: "/pipeline", label: "Pipeline" },
  { href: "/settings", label: "Settings" },
  { href: "/billing", label: "Billing" },
];

async function Account() {
  const s = await requireSession();
  return (
    <div className="space-y-2 border-t border-slate-700 pt-3 text-xs text-slate-300">
      <LiveRefresh workspaceId={s.workspaceId} />
      <p className="font-medium text-white">{s.workspaceName}</p>
      <p className="truncate">{s.email}</p>
      <p className="capitalize text-slate-400">{s.role}</p>
      {(await getPlatformAdmin()) && (
        <Link href="/admin" className="block font-medium text-emerald-300 hover:text-emerald-200">
          ReplyBay admin →
        </Link>
      )}
      <form action={signOut}>
        <button className="text-slate-300 underline hover:text-white">Sign out</button>
      </form>
    </div>
  );
}

/** A thin bar when the trial is ending, payment failed or the plan has lapsed. */
async function PlanBanner() {
  const s = await requireSession();
  const e = await getEntitlement(s.workspaceId);
  if (!e) return null;
  let text: string | null = null;
  let urgent = false;
  if (!e.active) {
    text = "Your free trial or plan has ended. Replies and new links are paused; incoming messages are still saved.";
    urgent = true;
  } else if (e.status === "past_due") {
    text = "Your last payment failed. Update your card to keep your plan.";
    urgent = true;
  } else if (e.status === "trialing" && !e.has_subscription) {
    const days = trialDaysLeft(e.trial_ends_at);
    if (days <= 7) text = `Free trial: ${days} day${days === 1 ? "" : "s"} left.`;
  }
  if (!text) return null;
  return (
    <div className={`flex items-center justify-between gap-3 px-4 py-2 text-sm ${urgent ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"}`}>
      <span>{text}</span>
      <Link href="/billing" className="shrink-0 font-medium underline">
        {s.role === "owner" ? "Choose a plan" : "See plan"}
      </Link>
    </div>
  );
}

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex h-dvh">
      <aside className="flex w-48 shrink-0 flex-col justify-between bg-slate-900 p-4">
        <nav className="space-y-1">
          <Link href="/dashboard" className="mb-4 block text-lg text-white" aria-label="ReplyBay dashboard">
            <Wordmark size={26} />
          </Link>
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className="block rounded px-2 py-1.5 text-sm text-slate-200 hover:bg-slate-800">
              {n.label}
            </Link>
          ))}
        </nav>
        <Suspense fallback={null}>
          <Account />
        </Suspense>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Suspense fallback={null}>
          <PlanBanner />
        </Suspense>
        <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
      </main>
    </div>
  );
}
