import { redirect } from "next/navigation";
import { updatePassword } from "@/app/actions/auth";
import { ActionForm, SubmitButton } from "@/components/forms";
import { inputClass } from "@/components/styles";
import { getUser } from "@/lib/dal";

// Reached from a reset email (signed in by /auth/confirm) or from Settings.
export default async function ResetPasswordPage() {
  const user = await getUser();
  if (!user) redirect("/login?error=link");
  return (
    <main className="flex min-h-screen items-center justify-center bg-lp-paper px-5 py-16 text-lp-ink">
      <div className="w-full max-w-sm space-y-6">
        <div>
          <h1 className="font-display text-4xl">Choose a new password</h1>
          <p className="mt-2 text-sm text-lp-muted">For {user.email}. Use at least 10 characters.</p>
        </div>
        <ActionForm action={updatePassword} className="space-y-4 rounded-2xl border border-lp-ink/10 bg-white p-6 shadow-sm">
          <label className="block text-sm font-medium">
            New password
            <input name="password" type="password" required minLength={10} maxLength={128} autoComplete="new-password" className={`mt-1 ${inputClass}`} />
          </label>
          <label className="block text-sm font-medium">
            Type it again
            <input name="confirm" type="password" required minLength={10} maxLength={128} autoComplete="new-password" className={`mt-1 ${inputClass}`} />
          </label>
          <SubmitButton>Save password</SubmitButton>
        </ActionForm>
      </div>
    </main>
  );
}
