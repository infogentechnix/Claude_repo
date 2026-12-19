import Link from "next/link";
import { Logo, Wordmark } from "@/components/brand/logo";
import { requestPasswordReset, signIn, signUp } from "@/app/actions/auth";
import { ActionForm, SubmitButton } from "@/components/forms";
import { inputClass } from "@/components/styles";

function Fields({ signup }: { signup?: boolean }) {
  return (
    <>
      <label className="block text-sm font-medium">
        Email
        <input name="email" type="email" required autoComplete="email" className={`mt-1 ${inputClass}`} />
      </label>
      <label className="block text-sm font-medium">
        Password
        <input
          name="password"
          type="password"
          required
          minLength={10}
          autoComplete={signup ? "new-password" : "current-password"}
          className={`mt-1 ${inputClass}`}
        />
        {signup && <span className="mt-1 block text-xs font-normal text-lp-muted">At least 10 characters.</span>}
      </label>
    </>
  );
}

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { mode, error } = await searchParams;
  const signup = mode === "signup";
  const forgot = mode === "forgot";
  const linkFailed = error === "link";
  return (
    <div className="grid min-h-screen bg-lp-paper text-lp-ink lg:grid-cols-[1fr_1.1fr]">
      <aside className="relative hidden overflow-hidden bg-rb-void p-12 text-rb-text lg:flex lg:flex-col lg:justify-between">
        <div className="rb-grid pointer-events-none absolute inset-0" />
        <div className="pointer-events-none absolute -bottom-40 -left-40 size-[30rem] rounded-full bg-rb-teal/25 blur-3xl" />
        <div className="pointer-events-none absolute -right-24 top-24 size-64 rounded-full bg-rb-cyan/15 blur-3xl" />
        <Link href="/" className="relative text-lg" aria-label="ReplyBay home">
          <Wordmark size={32} />
        </Link>
        <div className="relative">
          <Logo size={96} className="mb-8 drop-shadow-[0_0_30px_rgba(20,211,168,0.55)]" />
          <blockquote className="max-w-md font-display text-4xl font-semibold leading-tight tracking-[-0.03em]">
            Every WhatsApp chat, one <span className="rb-glow-text">calm</span> inbox.
          </blockquote>
        </div>
        <p className="relative text-sm text-rb-dim">Shared inbox, contacts, pipeline and auto-replies for your team.</p>
      </aside>

      <main className="flex items-center justify-center px-5 py-16">
        <div className="w-full max-w-sm space-y-6">
          <Link href="/" className="inline-flex text-base text-lp-ink lg:hidden" aria-label="ReplyBay home">
            <Wordmark size={28} />
          </Link>
          <div>
            <h1 className="font-display text-4xl">
              {signup ? "Create your account" : forgot ? "Reset your password" : "Welcome back"}
            </h1>
            <p className="mt-2 text-sm text-lp-muted">
              {signup
                ? "We'll email you a link to confirm your address."
                : forgot
                  ? "We'll email you a link to choose a new password."
                  : "Sign in to your team's inbox."}
            </p>
          </div>

          {linkFailed && (
            <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              That link has expired, was already used, or was opened in a different browser. Request a new one below
              and open it in this browser.
            </p>
          )}

          {signup ? (
            <ActionForm action={signUp} className="space-y-4 rounded-2xl border border-lp-ink/10 bg-white p-6 shadow-sm">
              <Fields signup />
              <p className="text-xs text-lp-muted">
                By creating an account you agree to our{" "}
                <Link href="/terms" className="underline underline-offset-2">terms</Link> and{" "}
                <Link href="/privacy" className="underline underline-offset-2">privacy policy</Link>.
              </p>
              <SubmitButton>Create account</SubmitButton>
            </ActionForm>
          ) : forgot ? (
            <ActionForm action={requestPasswordReset} className="space-y-4 rounded-2xl border border-lp-ink/10 bg-white p-6 shadow-sm">
              <label className="block text-sm font-medium">
                Email
                <input name="email" type="email" required autoComplete="email" className={`mt-1 ${inputClass}`} />
              </label>
              <SubmitButton>Email me a reset link</SubmitButton>
            </ActionForm>
          ) : (
            <ActionForm action={signIn} className="space-y-4 rounded-2xl border border-lp-ink/10 bg-white p-6 shadow-sm">
              <Fields />
              <div className="flex items-center justify-between gap-3">
                <SubmitButton>Sign in</SubmitButton>
                <Link href="/login?mode=forgot" className="text-sm font-medium text-lp-forest underline underline-offset-4">
                  Forgot password?
                </Link>
              </div>
            </ActionForm>
          )}

          <p className="text-center text-sm text-lp-muted">
            {signup || forgot ? (
              <>
                {forgot ? "Remembered it?" : "Already have an account?"}{" "}
                <Link href="/login" className="font-medium text-lp-forest underline underline-offset-4">
                  Sign in
                </Link>
              </>
            ) : (
              <>
                New here?{" "}
                <Link href="/login?mode=signup" className="font-medium text-lp-forest underline underline-offset-4">
                  Create an account
                </Link>
              </>
            )}
          </p>
        </div>
      </main>
    </div>
  );
}
