import Link from "next/link";
import { AppMock } from "./app-mock";

// Public landing page. Static server markup only: every claim here describes a
// feature the app actually ships (inbox, templates, contacts, pipeline,
// auto-replies, roles, workspaces) and the controls it actually has.

const features = [
  {
    tag: "Inbox",
    title: "One shared inbox, live",
    body: "Every chat from your WhatsApp Business numbers lands in one place and updates as it happens. Assign a chat, see who replied, never answer twice.",
    span: "md:col-span-4 md:row-span-2",
    dark: true,
  },
  {
    tag: "Pipeline",
    title: "Chats become deals",
    body: "Move each contact through your own stages, from first hello to won.",
    span: "md:col-span-2",
    dark: false,
  },
  {
    tag: "Contacts",
    title: "Know who you're talking to",
    body: "Names, notes and history in one card, searchable in a second.",
    span: "md:col-span-2",
    dark: false,
  },
  {
    tag: "Auto-replies",
    title: "Answers while you sleep",
    body: "Keyword replies for common questions. STOP and START are handled for you, and always win.",
    span: "md:col-span-3",
    dark: false,
  },
  {
    tag: "Templates",
    title: "Reach out after 24 hours",
    body: "Send your Meta-approved templates when the free reply window has closed.",
    span: "md:col-span-3",
    dark: false,
  },
];

const steps = [
  { n: "01", title: "Create your workspace", body: "Sign up with your business email and name your workspace. One app can hold many businesses, each fully separate." },
  { n: "02", title: "Connect your number", body: "Add your WhatsApp Business number from Meta. We check the token with Meta and store it encrypted." },
  { n: "03", title: "Bring in your team", body: "Add admins and agents. Owners stay in control; agents can reply but can't change settings." },
];

const safeguards = [
  ["Your data, walled off", "Each business sees only its own chats and contacts. The database itself enforces it, not just the screen."],
  ["Tokens locked away", "WhatsApp access tokens are encrypted and can never be read back, even by admins."],
  ["Only real messages get in", "Every message from Meta is checked against its signature before it is saved."],
  ["Guarded sign-in", "Repeated wrong passwords are slowed down, per email and per network."],
];

const heroStats = [
  ["1", "inbox for all your numbers"],
  ["3", "team roles"],
  ["∞", "businesses, kept apart"],
];

const inboxRows = [
  ["Ayesha K.", "Hamza", "w-3/4"],
  ["Bilal Traders", "Sana", "w-2/3"],
  ["Noor Boutique", "You", "w-1/2"],
];

function Mark() {
  return (
    <span className="grid size-8 place-items-center rounded-lg bg-lp-forest text-lp-lime">
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 5h16v10H9l-5 4z" />
        <path d="M8 10h8" />
      </svg>
    </span>
  );
}

function PrimaryCta({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <Link
      href="/login?mode=signup"
      className={`group inline-flex items-center gap-2 rounded-full bg-lp-forest px-6 py-3 text-sm font-semibold text-lp-lime transition hover:bg-lp-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-lp-forest ${className}`}
    >
      {children}
      <span className="transition-transform group-hover:translate-x-0.5" aria-hidden="true">
        →
      </span>
    </Link>
  );
}

function Nav() {
  return (
    <header className="sticky top-0 z-20 border-b border-lp-ink/10 bg-lp-paper/85 backdrop-blur">
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3.5">
        <Link href="/" className="flex items-center gap-2.5 whitespace-nowrap font-semibold tracking-tight">
          <Mark />
          WhatsApp CRM
        </Link>
        <div className="hidden items-center gap-8 text-sm text-lp-muted md:flex">
          <a href="#features" className="hover:text-lp-ink">Features</a>
          <a href="#how" className="hover:text-lp-ink">How it works</a>
          <a href="#security" className="hover:text-lp-ink">Security</a>
        </div>
        <div className="flex items-center gap-1 sm:gap-2">
          <Link href="/login" className="hidden whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium hover:bg-lp-ink/5 sm:inline-block">
            Sign in
          </Link>
          <Link href="/login?mode=signup" className="whitespace-nowrap rounded-full bg-lp-ink px-4 py-2 text-sm font-semibold text-lp-paper hover:bg-lp-forest">
            Get started
          </Link>
        </div>
      </nav>
    </header>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden">
      <div className="lp-grain pointer-events-none absolute inset-0" />
      <div className="pointer-events-none absolute -right-40 -top-40 size-[34rem] rounded-full bg-lp-lime/40 blur-3xl" />
      <div className="relative mx-auto grid max-w-6xl items-center gap-16 px-5 pb-28 pt-16 md:pt-24 lg:grid-cols-[1.15fr_1fr]">
        <div>
          <p className="lp-fade mb-6 inline-flex items-center gap-2 rounded-full border border-lp-ink/15 bg-white/60 px-3 py-1 font-mono text-[11px] uppercase tracking-[0.16em] text-lp-muted">
            <span className="size-1.5 rounded-full bg-lp-coral" />
            For teams that sell on WhatsApp
          </p>
          <h1 className="lp-fade font-display text-[clamp(2.6rem,1.6rem+3.4vw,4.3rem)] leading-[0.98] tracking-[-0.02em]">
            <span className="lg:whitespace-nowrap">Every WhatsApp chat,</span>
            <br />
            one{" "}
            <em className="relative inline-block italic">
              <span className="relative z-10">calm</span>
              <span className="absolute inset-x-[-0.08em] bottom-[0.08em] z-0 h-[0.32em] -rotate-1 rounded-sm bg-lp-lime" />
            </em>{" "}
            inbox.
          </h1>
          <p className="lp-fade-2 mt-7 max-w-xl text-lg leading-relaxed text-lp-muted">
            Your whole team answers customers from one shared inbox, tracks every lead through a simple pipeline, and lets auto-replies
            handle the routine questions.
          </p>
          <div className="lp-fade-2 mt-9 flex flex-wrap items-center gap-4">
            <PrimaryCta>Start free</PrimaryCta>
            <a href="#features" className="text-sm font-medium underline decoration-lp-ink/30 underline-offset-4 hover:decoration-lp-ink">
              See what it does
            </a>
          </div>
          <dl className="lp-fade-3 mt-12 grid max-w-md grid-cols-3 gap-6 border-t border-lp-ink/10 pt-6">
            {heroStats.map(([k, v]) => (
              <div key={v}>
                <dt className="font-display text-3xl">{k}</dt>
                <dd className="mt-1 text-xs leading-snug text-lp-muted">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="lg:pl-6">
          <AppMock />
        </div>
      </div>
    </section>
  );
}

function Features() {
  return (
    <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-28">
      <div className="mb-14 grid gap-6 md:grid-cols-2 md:items-end">
        <h2 className="font-display text-[clamp(2.2rem,1.4rem+2.6vw,3.6rem)] leading-[1.02] tracking-[-0.015em]">
          Everything a busy
          <br />
          WhatsApp team needs.
        </h2>
        <p className="max-w-md text-lp-muted md:justify-self-end">
          No spreadsheets, no shared phone passed around the office. Five tools that work together, built on the official WhatsApp
          Business Platform.
        </p>
      </div>
      <div className="grid gap-4 md:auto-rows-[minmax(13rem,auto)] md:grid-cols-6">
        {features.map((f) => (
          <article
            key={f.tag}
            className={`relative flex flex-col justify-between overflow-hidden rounded-3xl border p-7 transition duration-300 hover:-translate-y-1 ${f.span} ${
              f.dark
                ? "border-lp-forest bg-lp-forest text-lp-paper hover:shadow-[0_30px_60px_-30px_rgba(14,59,44,0.7)]"
                : "border-lp-ink/10 bg-white hover:border-lp-ink/25 hover:shadow-[0_24px_50px_-30px_rgba(16,35,28,0.4)]"
            }`}
          >
            <span
              className={`w-fit rounded-full px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.18em] ${
                f.dark ? "bg-lp-lime text-lp-forest" : "bg-lp-paper-2 text-lp-muted"
              }`}
            >
              {f.tag}
            </span>
            {f.dark && (
              <div className="my-8 space-y-2.5" aria-hidden="true">
                {inboxRows.map(([who, agent, w]) => (
                  <div key={who} className="flex items-center gap-3 rounded-2xl bg-white/5 px-4 py-3 ring-1 ring-white/10">
                    <span className="size-2 rounded-full bg-lp-lime" />
                    <span className="whitespace-nowrap text-sm">{who}</span>
                    <span className={`hidden h-1.5 rounded-full bg-white/15 sm:block ${w}`} />
                    <span className="ml-auto shrink-0 font-mono text-[10px] uppercase tracking-wider text-lp-lime/80">{agent}</span>
                  </div>
                ))}
              </div>
            )}
            <div>
              <h3 className={`font-display leading-tight ${f.dark ? "text-4xl" : "text-2xl"}`}>{f.title}</h3>
              <p className={`mt-3 max-w-md text-[15px] leading-relaxed ${f.dark ? "text-lp-paper/75" : "text-lp-muted"}`}>{f.body}</p>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function HowItWorks() {
  return (
    <section id="how" className="scroll-mt-20 border-y border-lp-ink/10 bg-lp-paper-2/60">
      <div className="mx-auto max-w-6xl px-5 py-28">
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-lp-muted">How it works</p>
        <h2 className="mt-3 max-w-2xl font-display text-[clamp(2.2rem,1.4rem+2.6vw,3.6rem)] leading-[1.02] tracking-[-0.015em]">
          Up and running in an afternoon.
        </h2>
        <ol className="mt-16 grid gap-12 md:grid-cols-3 md:gap-8">
          {steps.map((s) => (
            <li key={s.n} className="border-t-2 border-lp-ink pt-6">
              <span className="font-display text-6xl leading-none text-lp-forest/25">{s.n}</span>
              <h3 className="mt-4 text-xl font-semibold">{s.title}</h3>
              <p className="mt-2 leading-relaxed text-lp-muted">{s.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Security() {
  return (
    <section id="security" className="scroll-mt-20 bg-lp-ink text-lp-paper">
      <div className="mx-auto grid max-w-6xl gap-14 px-5 py-28 lg:grid-cols-[0.9fr_1.1fr]">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-lp-lime">Security</p>
          <h2 className="mt-3 font-display text-[clamp(2.2rem,1.4rem+2.6vw,3.6rem)] leading-[1.02] tracking-[-0.015em]">
            Your customers trust you with their chats.
            <span className="italic text-lp-lime"> We take that seriously.</span>
          </h2>
          <p className="mt-6 max-w-md leading-relaxed text-lp-paper/65">
            Checked against an 18-point security review before launch, and again before every release.
          </p>
        </div>
        <ul className="grid gap-px overflow-hidden rounded-3xl bg-white/10 sm:grid-cols-2">
          {safeguards.map(([title, body]) => (
            <li key={title} className="bg-lp-ink p-7">
              <span className="mb-5 grid size-9 place-items-center rounded-full bg-lp-lime/15 text-lp-lime">
                <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              </span>
              <h3 className="text-lg font-semibold">{title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-lp-paper/65">{body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Closing() {
  return (
    <section className="relative overflow-hidden">
      <div className="pointer-events-none absolute -bottom-48 left-1/2 size-[40rem] -translate-x-1/2 rounded-full bg-lp-lime/50 blur-3xl" />
      <div className="relative mx-auto max-w-4xl px-5 py-32 text-center">
        <h2 className="font-display text-[clamp(2.6rem,1.6rem+3.6vw,4.8rem)] leading-none tracking-[-0.02em]">
          Stop juggling phones.
          <br />
          <em className="italic">Start closing chats.</em>
        </h2>
        <p className="mx-auto mt-6 max-w-lg text-lg text-lp-muted">Create your workspace in a minute. Connect WhatsApp when you&apos;re ready.</p>
        <PrimaryCta className="mt-10">Create your workspace</PrimaryCta>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-lp-ink/10">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-8 text-sm text-lp-muted md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-2.5 text-lp-ink">
          <Mark />
          <span>
            WhatsApp CRM <span className="text-lp-muted">by Infogentechnix</span>
          </span>
        </div>
        <nav aria-label="Legal" className="flex gap-5">
          <Link href="/privacy" className="hover:text-lp-ink">Privacy</Link>
          <Link href="/terms" className="hover:text-lp-ink">Terms</Link>
        </nav>
        <p className="max-w-md text-xs leading-relaxed">
          © {new Date().getFullYear()} Infogentechnix. WhatsApp is a trademark of Meta Platforms, Inc. This product is not affiliated
          with or endorsed by Meta.
        </p>
      </div>
    </footer>
  );
}

export function Landing() {
  return (
    <div className="min-h-screen bg-lp-paper text-lp-ink">
      <Nav />
      <main>
        <Hero />
        <section className="bg-lp-forest text-lp-paper">
          <div className="mx-auto flex max-w-6xl flex-wrap items-baseline justify-between gap-x-10 gap-y-3 px-5 py-9 font-display text-[clamp(1.4rem,1rem+1.4vw,2.2rem)] leading-tight">
            <span>Reply faster.</span>
            <span className="italic text-lp-lime">Lose fewer leads.</span>
            <span>Know who&apos;s talking to whom.</span>
          </div>
        </section>
        <Features />
        <HowItWorks />
        <Security />
        <Closing />
      </main>
      <Footer />
    </div>
  );
}
