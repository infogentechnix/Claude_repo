"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Time } from "@/components/live";

export type ConversationRow = {
  id: string;
  name: string;
  phone: string;
  preview: string;
  lastAt: string;
  unread: number;
  status: "open" | "pending" | "closed";
  assignedTo: string | null;
  windowOpen: boolean;
  optedOut: boolean;
};

const TABS = ["open", "mine", "unassigned", "pending", "closed"] as const;

export function ConversationList({ rows, me }: { rows: ConversationRow[]; me: string }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("open");
  const [q, setQ] = useState("");
  const params = useParams<{ id?: string }>();

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => {
      const byTab =
        tab === "mine"
          ? r.assignedTo === me && r.status !== "closed"
          : tab === "unassigned"
            ? !r.assignedTo && r.status !== "closed"
            : r.status === tab;
      const bySearch =
        !needle || r.name.toLowerCase().includes(needle) || r.phone.includes(needle) || r.preview.toLowerCase().includes(needle);
      return byTab && bySearch;
    });
  }, [rows, tab, q, me]);

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-2 border-b p-3">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name, number, text"
          className="w-full rounded-md border px-2 py-1 text-sm"
        />
        <div className="flex flex-wrap gap-1">
          {TABS.map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`rounded px-2 py-0.5 text-xs capitalize ${tab === t ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-600"}`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>
      <ul className="flex-1 overflow-y-auto">
        {visible.length === 0 && <li className="p-4 text-sm text-slate-500">No conversations here.</li>}
        {visible.map((r) => (
          <li key={r.id}>
            <Link
              href={`/inbox/${r.id}`}
              className={`block border-b px-3 py-2 hover:bg-slate-50 ${params.id === r.id ? "bg-emerald-50" : ""}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`truncate text-sm ${r.unread ? "font-semibold" : ""}`}>{r.name}</span>
                <span className="shrink-0 text-xs text-slate-400">
                  <Time iso={r.lastAt} />
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs text-slate-500">{r.preview}</span>
                {r.unread > 0 && <span className="rounded-full bg-emerald-600 px-1.5 text-xs text-white">{r.unread}</span>}
              </div>
              <div className="mt-0.5 flex gap-1 text-[10px]">
                {r.windowOpen ? (
                  <span className="text-emerald-700">● reply window open</span>
                ) : (
                  <span className="text-slate-400">○ template only</span>
                )}
                {r.optedOut && <span className="text-red-600">STOP</span>}
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
