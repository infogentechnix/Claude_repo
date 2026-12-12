// A static, decorative picture of the app for the landing page. Pure markup:
// no data, no scripts. Names and messages are made-up samples.

const chats = [
  { name: "Ayesha K.", text: "Is the 3-month plan still on offer?", time: "09:41", unread: 2, active: true },
  { name: "Bilal Traders", text: "Invoice received, thank you", time: "09:12", unread: 0, active: false },
  { name: "Sara M.", text: "Can we talk tomorrow at 11?", time: "Yesterday", unread: 1, active: false },
  { name: "Noor Boutique", text: "Sent the catalogue 👍", time: "Mon", unread: 0, active: false },
];

const stages = [
  { label: "New", count: 12, tone: "bg-lp-paper-2 text-lp-ink" },
  { label: "Qualified", count: 7, tone: "bg-lp-lime/70 text-lp-ink" },
  { label: "Won", count: 4, tone: "bg-lp-forest text-lp-lime" },
];

function initials(name: string): string {
  return name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2);
}

export function AppMock() {
  return (
    <div className="relative" aria-hidden="true">
      <div className="lp-rise relative overflow-hidden rounded-2xl border border-lp-ink/10 bg-white shadow-[0_40px_80px_-30px_rgba(16,35,28,0.45)]">
        <div className="flex items-center gap-1.5 border-b border-lp-ink/10 bg-lp-paper-2 px-4 py-2.5">
          <span className="size-2.5 rounded-full bg-lp-coral" />
          <span className="size-2.5 rounded-full bg-amber-300" />
          <span className="size-2.5 rounded-full bg-lp-lime" />
          <span className="ml-3 font-mono text-[10px] uppercase tracking-[0.18em] text-lp-muted">Inbox · Sales team</span>
        </div>
        <div className="grid grid-cols-[minmax(0,0.95fr)_minmax(0,1.2fr)]">
          <ul className="border-r border-lp-ink/10">
            {chats.map((c) => (
              <li key={c.name} className={`flex gap-2.5 border-b border-lp-ink/5 px-3 py-3 ${c.active ? "bg-lp-lime/30" : ""}`}>
                <span
                  className={`grid size-8 shrink-0 place-items-center rounded-full text-[11px] font-semibold ${
                    c.active ? "bg-lp-forest text-lp-lime" : "bg-lp-paper-2 text-lp-forest"
                  }`}
                >
                  {initials(c.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[12px] font-semibold text-lp-ink">{c.name}</span>
                    <span className="shrink-0 text-[10px] text-lp-muted">{c.time}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[11px] text-lp-muted">{c.text}</span>
                    {c.unread > 0 && (
                      <span className="grid size-4 shrink-0 place-items-center rounded-full bg-lp-coral text-[9px] font-bold text-white">
                        {c.unread}
                      </span>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div className="flex flex-col bg-lp-paper/70">
            <div className="flex items-center justify-between border-b border-lp-ink/10 bg-white px-4 py-2.5">
              <div>
                <div className="text-[12px] font-semibold text-lp-ink">Ayesha K.</div>
                <div className="text-[10px] text-lp-muted">Assigned to Hamza</div>
              </div>
              <span className="rounded-full bg-lp-forest px-2 py-0.5 text-[10px] font-medium text-lp-lime">Qualified</span>
            </div>
            <div className="flex flex-1 flex-col gap-2 px-4 py-4 text-[11px] leading-snug">
              <p className="max-w-[82%] self-start rounded-2xl rounded-tl-sm bg-white px-3 py-2 text-lp-ink shadow-sm">
                Salaam! Is the 3-month plan still on offer?
              </p>
              <p className="max-w-[82%] self-end rounded-2xl rounded-tr-sm bg-lp-forest px-3 py-2 text-white">
                Walaikum salaam Ayesha, yes, until Friday. Shall I send the details?
              </p>
              <p className="max-w-[82%] self-start rounded-2xl rounded-tl-sm bg-white px-3 py-2 text-lp-ink shadow-sm">Yes please 🙏</p>
              <span className="mt-1 self-end font-mono text-[9px] uppercase tracking-[0.16em] text-lp-muted">Read · 09:42</span>
            </div>
            <div className="m-3 flex items-center gap-2 rounded-xl border border-lp-ink/10 bg-white px-3 py-2">
              <span className="flex-1 text-[11px] text-lp-muted">Type a reply…</span>
              <span className="grid size-6 place-items-center rounded-full bg-lp-lime text-[11px] text-lp-forest">➤</span>
            </div>
          </div>
        </div>
      </div>

      <div className="lp-float absolute -bottom-10 -left-6 hidden w-60 rounded-xl border border-lp-ink/10 bg-white p-3 shadow-[0_24px_50px_-24px_rgba(16,35,28,0.5)] sm:block">
        <div className="mb-2 font-mono text-[9px] uppercase tracking-[0.18em] text-lp-muted">Pipeline this week</div>
        <div className="grid grid-cols-3 gap-1.5 text-[10px]">
          {stages.map((s) => (
            <div key={s.label} className={`rounded-lg px-2 py-2 ${s.tone}`}>
              <div className="font-display text-xl leading-none">{s.count}</div>
              <div className="mt-1 opacity-80">{s.label}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="lp-float-late absolute -right-4 -top-5 hidden items-center gap-2 rounded-full border border-lp-ink/10 bg-white py-1.5 pl-1.5 pr-3 text-[11px] shadow-[0_20px_40px_-20px_rgba(16,35,28,0.5)] sm:flex">
        <span className="grid size-6 place-items-center rounded-full bg-lp-coral text-[11px] text-white">⚡</span>
        <span className="text-lp-ink">
          Auto-reply sent <span className="text-lp-muted">· instantly</span>
        </span>
      </div>
    </div>
  );
}
