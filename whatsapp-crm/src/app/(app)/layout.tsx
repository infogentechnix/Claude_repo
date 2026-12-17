import Link from "next/link";
import { Suspense } from "react";
import { signOut } from "@/app/actions/auth";
import { LiveRefresh } from "@/components/live";
import { requireSession } from "@/lib/dal";

const NAV = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/inbox", label: "Inbox" },
  { href: "/contacts", label: "Contacts" },
  { href: "/capture", label: "Lead capture" },
  { href: "/pipeline", label: "Pipeline" },
  { href: "/settings", label: "Settings" },
];

async function Account() {
  const s = await requireSession();
  return (
    <div className="space-y-2 border-t border-slate-700 pt-3 text-xs text-slate-300">
      <LiveRefresh workspaceId={s.workspaceId} />
      <p className="font-medium text-white">{s.workspaceName}</p>
      <p className="truncate">{s.email}</p>
      <p className="capitalize text-slate-400">{s.role}</p>
      <form action={signOut}>
        <button className="text-slate-300 underline hover:text-white">Sign out</button>
      </form>
    </div>
  );
}

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex h-dvh">
      <aside className="flex w-48 shrink-0 flex-col justify-between bg-slate-900 p-4">
        <nav className="space-y-1">
          <p className="mb-4 text-lg font-semibold text-emerald-400">WA CRM</p>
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
      <main className="min-w-0 flex-1 overflow-hidden">{children}</main>
    </div>
  );
}
