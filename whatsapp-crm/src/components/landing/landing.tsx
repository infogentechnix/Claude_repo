import Link from "next/link";
import { Logo, Wordmark } from "@/components/brand/logo";
import { AppMock } from "./app-mock";
import { HeroScene } from "./hero-scene";

// Public landing page. Server markup, plus one client island: the 3D hero
// scene, which loads after the page has painted. Every claim here describes a
// feature the app actually ships.

const features = [
  {
    tag: "Inbox",
    title: "One shared inbox, live",
    body: "Every chat from your WhatsApp Business numbers lands in one place and updates as it happens. Assign a chat, see who replied, never answer twice.",
    span: "md:col-span-4 md:row-span-2",
    hero: true,
  },
  { tag: "Leads", title: "Links, QR codes and forms", body: "Capture leads from ads, posters and your website, and see which source brings the sales.", span: "md:col-span-2", hero: false },
  { tag: "Pipeline", title: "Chats become deals", body: "Move each contact through your own stages, from first hello to won.", span: "md:col-span-2", hero: false },
  { tag: "Auto-replies", title: "Answers while you sleep", body: "Keyword replies for common questions. STOP and START are handled for you, and always win.", span: "md:col-span-3", hero: false },
  { tag: "Templates", title: "Reach out after 24 hours", body: "Send your Meta-approved templates when the free reply window has closed.", span: "md:col-span-3", hero: false },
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

const H2 = "font-display text-[clamp(2.1rem,1.3rem+2.6vw,3.5rem)] font-semibold leading-[1.04] tracking-[-0.025em]";
const EYEBROW = "font-mono text-[11px] uppercase tracking-[0.2em] text-rb-teal";

function PrimaryCta({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <Link
      href="/login?mode=signup"
      className={`group relative inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-rb-cyan via-rb-teal to-rb-green px-6 py-3 text-sm font-semibold text-rb-void shadow-[0_0_30px_-4px_rgba(20,211,168,0.7)] transition hover:shadow-[0_0_44px_-2px_rgba(62,224,122,0.85)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rb-teal ${className}`}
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
    <header className="sticky top-0 z-20 border-b border-white/5 bg-rb-void/70 backdrop-blur-xl">
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3.5" aria-label="Main">
        <Link href="/" className="whitespace-nowrap text-lg text-rb-text" aria-label="ReplyBay home">
          <Wordmark size={30} />
        </Link>
        <div className="hidden items-center gap-8 text-sm text-rb-dim md:flex">
          <a href="#features" className="hover:text-rb-text">Features</a>
          <a href="#how" className="hover:text-rb-text">How it works</a>
          <a href="#security" className="hover:text-rb-text">Security</a>
        </div>
        <div className="flex items-center gap-1 sm:gap-2">
          <Link href="/login" className="hidden whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium text-rb-text hover:bg-white/5 sm:inline-block">
            Sign in
          </Link>
          <Link href="/login?mode=signup" className="whitespace-nowrap rounded-full border border-rb-teal/50 px-4 py-2 text-sm font-semibold text-rb-text hover:bg-rb-teal/10 rb-ring">
            Get started
          </Link>
        </div>
      </nav>
    </header>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden" aria-labelledby="hero-heading">
      <div className="rb-grid pointer-events-none absolute inset-0" />
      <div className="pointer-events-none absolute -left-40 top-10 size-[30rem] rounded-full bg-rb-cyan/15 blur-3xl" />
      <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-5 pb-20 pt-14 md:pt-20 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <p className="lp-fade mb-6 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 font-mono text-[11px] uppercase tracking-[0.16em] text-rb-dim">
            <span className="size-1.5 rounded-full bg-rb-green shadow-[0_0_8px_#3ee07a]" />
            For teams that sell on WhatsApp
          </p>
          <h1 id="hero-heading" className="lp-fade font-display text-[clamp(2.6rem,1.5rem+3.6vw,4.5rem)] font-semibold leading-[0.98] tracking-[-0.035em]">
            Every WhatsApp chat,
            <br />
            one <span className="rb-glow-text">calm</span> inbox.
          </h1>
          <p className="lp-fade-2 mt-7 max-w-xl text-lg leading-relaxed text-rb-dim">
            Your whole team answers customers from one shared inbox, tracks every lead through a simple pipeline, and lets auto-replies
            handle the routine questions.
          </p>
          <div className="lp-fade-2 mt-9 flex flex-wrap items-center gap-5">
            <PrimaryCta>Start free for 14 days</PrimaryCta>
            <a href="#features" className="text-sm font-medium text-rb-text underline decoration-rb-teal/40 underline-offset-4 hover:decoration-rb-teal">
              See what it does
            </a>
          </div>
          <dl className="lp-fade-3 mt-12 grid max-w-md grid-cols-3 gap-6 border-t border-white/10 pt-6">
            {heroStats.map(([k, v]) => (
              <div key={v}>
                <dt className="font-display text-3xl font-semibold text-rb-text">{k}</dt>
                <dd className="mt-1 text-xs leading-snug text-rb-dim">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="flex justify-center lg:justify-end">
          <HeroScene />
        </div>
      </div>
    </section>
  );
}

function Product() {
  return (
    <section className="relative px-5 pb-24" aria-label="The app">
      <div className="relative mx-auto max-w-5xl">
        <div className="pointer-events-none absolute -inset-x-10 -inset-y-8 rounded-[3rem] bg-gradient-to-r from-rb-cyan/20 via-rb-teal/10 to-rb-green/20 blur-3xl" />
        <div className="relative rounded-[1.75rem] p-2 rb-glass">
          <AppMock />
        </div>
      </div>
    </section>
  );
}

function Features() {
  return (
    <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-24" aria-labelledby="features-heading">
      <div className="mb-14 grid gap-6 md:grid-cols-2 md:items-end">
        <div>
          <p className={EYEBROW}>Features</p>
          <h2 id="features-heading" className={`mt-3 ${H2}`}>
            Everything a busy
            <br />
            WhatsApp team needs.
          </h2>
        </div>
        <p className="max-w-md text-rb-dim md:justify-self-end">
          No spreadsheets, no shared phone passed around the office. Tools that work together, built on the official WhatsApp Business
          Platform.
        </p>
      </div>
      <div className="grid gap-4 md:auto-rows-[minmax(13rem,auto)] md:grid-cols-6">
        {features.map((f) => (
          <article
            key={f.tag}
            className={`group relative flex flex-col justify-between overflow-hidden rounded-3xl p-7 transition duration-300 hover:-translate-y-1 ${f.span} ${
              f.hero ? "border border-rb-teal/30 bg-gradient-to-br from-rb-panel to-rb-deep rb-ring" : "rb-glass hover:border-rb-teal/30"
            }`}
          >
            <div className="pointer-events-none absolute -right-16 -top-16 size-48 rounded-full bg-rb-teal/10 opacity-0 blur-2xl transition group-hover:opacity-100" />
            <span className="w-fit rounded-full border border-rb-teal/30 bg-rb-teal/10 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.18em] text-rb-teal">
              {f.tag}
            </span>
            {f.hero && (
              <div className="my-8 space-y-2.5" aria-hidden="true">
                {inboxRows.map(([who, agent, w]) => (
                  <div key={who} className="flex items-center gap-3 rounded-2xl bg-white/[0.04] px-4 py-3 ring-1 ring-white/10">
                    <span className="size-2 rounded-full bg-rb-green shadow-[0_0_8px_#3ee07a]" />
                    <span className="whitespace-nowrap text-sm text-rb-text">{who}</span>
                    <span className={`hidden h-1.5 rounded-full bg-gradient-to-r from-rb-teal/40 to-transparent sm:block ${w}`} />
                    <span className="ml-auto shrink-0 font-mono text-[10px] uppercase tracking-wider text-rb-teal">{agent}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="relative">
              <h3 className={`font-display font-semibold leading-tight tracking-[-0.02em] text-rb-text ${f.hero ? "text-4xl" : "text-2xl"}`}>{f.title}</h3>
              <p className="mt-3 max-w-md text-[15px] leading-relaxed text-rb-dim">{f.body}</p>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function HowItWorks() {
  return (
    <section id="how" className="relative scroll-mt-20 border-y border-white/5 bg-rb-deep" aria-labelledby="how-heading">
      <div className="mx-auto max-w-6xl px-5 py-24">
        <p className={EYEBROW}>How it works</p>
        <h2 id="how-heading" className={`mt-3 max-w-2xl ${H2}`}>
          Up and running in an afternoon.
        </h2>
        <ol className="mt-16 grid gap-12 md:grid-cols-3 md:gap-8">
          {steps.map((s) => (
            <li key={s.n} className="relative border-t border-rb-teal/40 pt-6">
              <span className="absolute -top-[5px] left-0 size-2.5 rounded-full bg-rb-teal shadow-[0_0_12px_#14d3a8]" />
              <span className="rb-glow-text font-display text-6xl font-semibold leading-none opacity-60">{s.n}</span>
              <h3 className="mt-4 text-xl font-semibold text-rb-text">{s.title}</h3>
              <p className="mt-2 leading-relaxed text-rb-dim">{s.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Security() {
  return (
    <section id="security" className="scroll-mt-20" aria-labelledby="security-heading">
      <div className="mx-auto grid max-w-6xl gap-14 px-5 py-24 lg:grid-cols-[0.9fr_1.1fr]">
        <div>
          <p className={EYEBROW}>Security</p>
          <h2 id="security-heading" className={`mt-3 ${H2}`}>
            Your customers trust you with their chats.
            <span className="rb-glow-text"> We take that seriously.</span>
          </h2>
          <p className="mt-6 max-w-md leading-relaxed text-rb-dim">Checked against an 18-point security review before launch, and again before every release.</p>
        </div>
        <ul className="grid gap-px overflow-hidden rounded-3xl bg-white/10 sm:grid-cols-2">
          {safeguards.map(([title, body]) => (
            <li key={title} className="bg-rb-void p-7">
              <span className="mb-5 grid size-9 place-items-center rounded-full bg-rb-teal/15 text-rb-teal ring-1 ring-rb-teal/30">
                <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              </span>
              <h3 className="text-lg font-semibold text-rb-text">{title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-rb-dim">{body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Closing() {
  return (
    <section className="relative overflow-hidden" aria-labelledby="closing-heading">
      <div className="rb-grid pointer-events-none absolute inset-0" />
      <div className="pointer-events-none absolute -bottom-56 left-1/2 size-[42rem] -translate-x-1/2 rounded-full bg-rb-teal/25 blur-3xl" />
      <div className="relative mx-auto max-w-4xl px-5 py-32 text-center">
        <Logo size={64} className="mx-auto mb-8 drop-shadow-[0_0_24px_rgba(20,211,168,0.6)]" />
        <h2 id="closing-heading" className="font-display text-[clamp(2.6rem,1.6rem+3.6vw,4.8rem)] font-semibold leading-none tracking-[-0.035em]">
          Stop juggling phones.
          <br />
          <span className="rb-glow-text">Start closing chats.</span>
        </h2>
        <p className="mx-auto mt-6 max-w-lg text-lg text-rb-dim">Create your workspace in a minute. Connect WhatsApp when you&apos;re ready.</p>
        <PrimaryCta className="mt-10">Create your workspace</PrimaryCta>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-white/5">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-8 text-sm text-rb-dim md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-2.5 text-rb-text">
          <Logo size={28} />
          <span>
            ReplyBay <span className="text-rb-dim">by Infogentechnix</span>
          </span>
        </div>
        <nav aria-label="Legal" className="flex gap-5">
          <Link href="/privacy" className="hover:text-rb-text">Privacy</Link>
          <Link href="/terms" className="hover:text-rb-text">Terms</Link>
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
    <div className="min-h-screen bg-rb-void text-rb-text">
      <Nav />
      <main>
        <Hero />
        <Product />
        <section className="border-y border-white/5 bg-gradient-to-r from-rb-deep via-rb-panel to-rb-deep" aria-label="Why ReplyBay">
          <div className="mx-auto flex max-w-6xl flex-wrap items-baseline justify-between gap-x-10 gap-y-3 px-5 py-9 font-display text-[clamp(1.3rem,1rem+1.3vw,2rem)] font-semibold leading-tight tracking-[-0.02em]">
            <span>Reply faster.</span>
            <span className="rb-glow-text">Lose fewer leads.</span>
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
