import { Suspense } from "react";
import { openBillingPortal, startCheckout } from "@/app/actions/billing";
import { ActionForm, SubmitButton } from "@/components/forms";
import { PLANS, formatAud, trialDaysLeft, type PaidPlan } from "@/lib/billing";
import { getPlanPrices } from "@/lib/plan-prices";
import { requireSession } from "@/lib/dal";
import { getEntitlement } from "@/lib/entitlement";

const STATUS: Record<string, string> = {
  trialing: "Free trial",
  active: "Active",
  past_due: "Payment failed: Stripe is retrying your card",
  unpaid: "Unpaid",
  canceled: "Cancelled",
  incomplete: "Waiting for first payment",
  incomplete_expired: "First payment failed",
  paused: "Paused",
};

const dateAu = (iso: string) =>
  new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Sydney" }).format(new Date(iso));

const limitText = (n: number | null) => (n === null ? "Unlimited" : String(n));

async function Billing({ searchParams }: { searchParams: Promise<{ checkout?: string }> }) {
  const session = await requireSession();
  const { checkout } = await searchParams;
  const e = await getEntitlement(session.workspaceId);
  if (!e) return <p className="text-sm text-slate-500">No billing information for this workspace.</p>;
  const owner = session.role === "owner";
  const prices = await getPlanPrices();
  // A complimentary plan needs no subscription, so the plan picker is hidden.
  const live = (e.has_subscription && e.status !== "canceled" && e.status !== "incomplete_expired") || !!e.complimentary;
  const planName = e.plan === "trial" ? "Free trial" : PLANS[e.plan as PaidPlan].name;

  return (
    <div className="max-w-4xl space-y-6">
      {checkout === "success" && (
        <p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">
          Thanks! Your plan is being set up; this page updates within a minute.
        </p>
      )}
      {checkout === "cancelled" && <p className="rounded-md bg-slate-100 p-3 text-sm text-slate-700">Checkout was cancelled; nothing was charged.</p>}

      <section className="rounded-lg border bg-white p-4">
        <h2 className="font-medium">
          {planName} ·{" "}
          <span className={e.active ? "text-emerald-700" : "text-red-700"}>
            {e.complimentary ? "Complimentary" : e.plan === "trial" ? (e.active ? "Active" : "Ended") : (STATUS[e.status] ?? e.status)}
          </span>
        </h2>
        <div className="mt-1 space-y-1 text-sm text-slate-600">
          {e.complimentary && (
            <p className="text-emerald-700">
              This workspace is on a free plan from ReplyBay{e.complimentary_until ? ` until ${dateAu(e.complimentary_until)}` : ""}. Nothing is charged.
            </p>
          )}
          {!e.complimentary && e.status === "trialing" && (
            <p>
              {e.active
                ? `${trialDaysLeft(e.trial_ends_at)} days left · trial ends ${dateAu(e.trial_ends_at)}`
                : `Trial ended ${dateAu(e.trial_ends_at)}`}
              {live ? "; your card is charged then." : "."}
            </p>
          )}
          {e.current_period_end && e.status !== "trialing" && (
            <p>
              {e.cancel_at_period_end ? "Ends" : "Renews"} on {dateAu(e.current_period_end)}.
            </p>
          )}
          {!e.active && <p className="text-red-700">Replies, templates, new links and new users are paused until a plan is chosen. Incoming messages are still saved.</p>}
          <p>
            Users {e.seats_used} of {limitText(e.seat_limit)} · Lead links {e.links_used} of {limitText(e.link_limit)}
          </p>
        </div>
        {owner && e.has_subscription && (
          <ActionForm action={openBillingPortal} className="mt-3">
            <SubmitButton variant="ghost">Manage billing, invoices and card</SubmitButton>
          </ActionForm>
        )}
      </section>

      {!live && (
        <section>
          <h2 className="mb-2 font-medium">Choose a plan</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            {(Object.keys(PLANS) as PaidPlan[]).map((p) => (
              <div key={p} className={`rounded-lg border bg-white p-4 ${p === "growth" ? "border-emerald-500 ring-1 ring-emerald-500" : ""}`}>
                <p className="font-semibold">{PLANS[p].name}</p>
                <p className="mt-1 text-2xl font-bold">
                  {formatAud(prices[p])}
                  <span className="text-sm font-normal text-slate-500">/month</span>
                </p>
                <p className="text-xs text-slate-500">incl. GST · cancel any time</p>
                <p className="mt-2 text-sm text-slate-600">{PLANS[p].blurb}</p>
                <ul className="mt-2 space-y-1 text-sm">
                  <li>{PLANS[p].seats} users</li>
                  <li>{limitText(PLANS[p].leadLinks)} lead links, QR codes and forms</li>
                  <li>Shared inbox, pipeline and leads dashboard</li>
                </ul>
                {owner ? (
                  <ActionForm action={startCheckout} className="mt-3">
                    <input type="hidden" name="plan" value={p} />
                    <SubmitButton>{e.status === "trialing" && e.active ? "Choose (trial days kept)" : "Choose"}</SubmitButton>
                  </ActionForm>
                ) : null}
              </div>
            ))}
          </div>
          {!owner && <p className="mt-3 text-sm text-slate-500">Only the workspace owner can choose a plan.</p>}
          <p className="mt-3 text-xs text-slate-500">
            Payments are processed by Stripe; we never see your card number. You get a tax invoice with GST for each payment.
          </p>
        </section>
      )}
    </div>
  );
}

export default function BillingPage({ searchParams }: PageProps<"/billing">) {
  return (
    <div className="h-full overflow-y-auto p-6">
      <h1 className="mb-4 text-xl font-semibold">Plan and billing</h1>
      <Suspense fallback={<p className="text-sm text-slate-500">Loading…</p>}>
        <Billing searchParams={searchParams as Promise<{ checkout?: string }>} />
      </Suspense>
    </div>
  );
}
