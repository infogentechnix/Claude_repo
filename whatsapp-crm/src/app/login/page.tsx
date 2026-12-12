import Link from "next/link";
import { signIn, signUp } from "@/app/actions/auth";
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
  const { mode } = await searchParams;
  const signup = mode === "signup";
  return (
    <div className="grid min-h-screen bg-lp-paper text-lp-ink lg:grid-cols-[1fr_1.1fr]">
      <aside className="relative hidden overflow-hidden bg-lp-forest p-12 text-lp-paper lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -bottom-40 -left-40 size-[30rem] rounded-full bg-lp-lime/20 blur-3xl" />
        <Link href="/" className="relative font-semibold tracking-tight text-lp-lime">
          ← WhatsApp CRM
        </Link>
        <blockquote className="relative max-w-md font-display text-4xl leading-tight">
          Every WhatsApp chat, one <em className="italic text-lp-lime">calm</em> inbox.
        </blockquote>
        <p className="relative text-sm text-lp-paper/60">Shared inbox, contacts, pipeline and auto-replies for your team.</p>
      </aside>

      <main className="flex items-center justify-center px-5 py-16">
        <div className="w-full max-w-sm space-y-6">
          <Link href="/" className="text-sm font-semibold text-lp-forest lg:hidden">
            ← WhatsApp CRM
          </Link>
          <div>
            <h1 className="font-display text-4xl">{signup ? "Create your account" : "Welcome back"}</h1>
            <p className="mt-2 text-sm text-lp-muted">
              {signup ? "We'll email you a link to confirm your address." : "Sign in to your team's inbox."}
            </p>
          </div>

          {signup ? (
            <ActionForm action={signUp} className="space-y-4 rounded-2xl border border-lp-ink/10 bg-white p-6 shadow-sm">
              <Fields signup />
              <SubmitButton>Create account</SubmitButton>
            </ActionForm>
          ) : (
            <ActionForm action={signIn} className="space-y-4 rounded-2xl border border-lp-ink/10 bg-white p-6 shadow-sm">
              <Fields />
              <SubmitButton>Sign in</SubmitButton>
            </ActionForm>
          )}

          <p className="text-center text-sm text-lp-muted">
            {signup ? (
              <>
                Already have an account?{" "}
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
