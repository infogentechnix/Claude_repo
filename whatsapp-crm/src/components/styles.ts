// Shared class strings. Kept out of "use client" files so server components can
// use them: a value imported from a client module arrives on the server as a
// client reference, not as the string.

export const inputClass =
  "w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500";
