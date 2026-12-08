import { signIn, signUp } from "@/app/actions/auth";
import { ActionForm, SubmitButton, inputClass } from "@/components/forms";

function Fields() {
  return (
    <>
      <label className="block text-sm">
        Email
        <input name="email" type="email" required autoComplete="email" className={inputClass} />
      </label>
      <label className="block text-sm">
        Password
        <input name="password" type="password" required minLength={10} autoComplete="current-password" className={inputClass} />
      </label>
    </>
  );
}

export default function LoginPage() {
  return (
    <main className="mx-auto mt-24 w-full max-w-sm space-y-8 px-4">
      <div>
        <h1 className="text-2xl font-semibold">WhatsApp CRM</h1>
        <p className="text-sm text-slate-500">Shared inbox, contacts and pipeline for your team.</p>
      </div>
      <ActionForm action={signIn} className="space-y-3 rounded-lg border bg-white p-5">
        <h2 className="font-medium">Sign in</h2>
        <Fields />
        <SubmitButton>Sign in</SubmitButton>
      </ActionForm>
      <details className="rounded-lg border bg-white p-5">
        <summary className="cursor-pointer font-medium">New here? Create an account</summary>
        <ActionForm action={signUp} className="mt-3 space-y-3">
          <Fields />
          <SubmitButton variant="ghost">Create account</SubmitButton>
        </ActionForm>
      </details>
    </main>
  );
}
