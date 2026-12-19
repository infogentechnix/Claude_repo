import Link from "next/link";
import { Wordmark } from "@/components/brand/logo";
import type { ReactNode } from "react";
import { LEGAL } from "@/lib/legal";

type LegalPageProps = { title: string; children: ReactNode };

/** Shared layout for the public privacy policy and terms pages. */
export function LegalPage({ title, children }: LegalPageProps) {
  return (
    <div className="min-h-screen bg-lp-paper text-lp-ink">
      <header className="border-b border-lp-ink/10">
        <nav className="mx-auto flex max-w-3xl items-center justify-between px-5 py-4 text-sm">
          <Link href="/" className="text-base" aria-label={`${LEGAL.product} home`}>
            <Wordmark size={26} />
          </Link>
          <div className="flex gap-4 text-lp-muted">
            <Link href="/privacy" className="hover:text-lp-ink">Privacy</Link>
            <Link href="/terms" className="hover:text-lp-ink">Terms</Link>
          </div>
        </nav>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-12">
        <h1 className="font-display text-4xl">{title}</h1>
        <p className="mt-2 text-sm text-lp-muted">
          Effective {LEGAL.effective} · {LEGAL.operator}
          {LEGAL.abn ? ` · ABN ${LEGAL.abn}` : ""}
        </p>
        <div className="legal mt-8 space-y-4 text-[0.95rem] leading-relaxed [&_h2]:mt-10 [&_h2]:font-display [&_h2]:text-2xl [&_h3]:mt-6 [&_h3]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1.5 [&_a]:text-lp-forest [&_a]:underline [&_a]:underline-offset-4">
          {children}
        </div>
      </main>
      <footer className="border-t border-lp-ink/10">
        <p className="mx-auto max-w-3xl px-5 py-8 text-xs text-lp-muted">
          © {new Date().getFullYear()} {LEGAL.operator}. WhatsApp is a trademark of Meta Platforms, Inc. This product is
          not affiliated with or endorsed by Meta.
        </p>
      </footer>
    </div>
  );
}

/** The contact address as a mailto link. */
export function ContactEmail() {
  return <a href={`mailto:${LEGAL.contactEmail}`}>{LEGAL.contactEmail}</a>;
}
