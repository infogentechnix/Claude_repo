import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createWorkspace } from "@/app/actions/workspace";
import { ActionForm, SubmitButton } from "@/components/forms";
import { inputClass } from "@/components/styles";
import { getSession, requireUser } from "@/lib/dal";

async function Gate() {
  await requireUser();
  if (await getSession()) redirect("/inbox");
  return (
    <ActionForm action={createWorkspace} className="space-y-3 rounded-lg border bg-white p-5">
      <label className="block text-sm">
        Business name
        <input name="name" required maxLength={100} className={inputClass} placeholder="Acme Traders" />
      </label>
      <SubmitButton>Create workspace</SubmitButton>
    </ActionForm>
  );
}

export default function OnboardingPage() {
  return (
    <main className="mx-auto mt-24 w-full max-w-sm space-y-6 px-4">
      <div>
        <h1 className="text-2xl font-semibold">Set up your workspace</h1>
        <p className="text-sm text-slate-500">You will be its owner. Invite your team from Settings afterwards.</p>
      </div>
      <Suspense fallback={<p className="text-sm text-slate-500">Loading…</p>}>
        <Gate />
      </Suspense>
    </main>
  );
}
