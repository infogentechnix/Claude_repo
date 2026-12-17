import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { submitLeadForm } from "@/app/actions/capture";
import { ActionForm, SubmitButton } from "@/components/forms";
import { inputClass } from "@/components/styles";
import { CODE_PATTERN, prefillWithRef, waMeUrl } from "@/lib/capture";
import { adminClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Contact us", robots: { index: false, follow: false } };

type Info = { business: string; heading: string | null; privacy_url: string; prefill: string; wa_number: string };

async function formInfo(code: string): Promise<Info | null> {
  if (!CODE_PATTERN.test(code)) return null;
  const { data } = await adminClient().rpc("lead_form_info", { p_code: code });
  return (data as Info | null) ?? null;
}

// The privacy link was checked to be https:// when it was saved; check again here.
const safeHttps = (url: string) => (/^https:\/\/\S+$/.test(url) ? url : undefined);

export default async function LeadFormPage({ params, searchParams }: PageProps<"/f/[code]">) {
  const code = (await params).code.toUpperCase();
  const sent = (await searchParams).sent === "1";
  const info = await formInfo(code);
  if (!info) notFound();
  const whatsapp = waMeUrl(info.wa_number, prefillWithRef(info.prefill, code));

  return (
    <main className="min-h-dvh bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-md space-y-5 rounded-xl border bg-white p-6 shadow-sm">
        <div>
          <p className="text-sm text-slate-500">{info.business}</p>
          <h1 className="text-xl font-semibold text-slate-900">{info.heading || "Send us a message"}</h1>
        </div>

        {sent ? (
          <div className="space-y-4">
            <p className="text-slate-700">Thanks, we&apos;ve got your details and will be in touch on WhatsApp.</p>
            <a
              href={whatsapp}
              rel="noopener noreferrer"
              className="block rounded-full bg-[#25D366] px-4 py-3 text-center font-semibold text-white"
            >
              Continue on WhatsApp now
            </a>
          </div>
        ) : (
          <ActionForm action={submitLeadForm} className="space-y-3">
            <input type="hidden" name="code" value={code} />
            {/* Honeypot: hidden from people, filled by bots. */}
            <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
              <label>
                Website <input name="website" tabIndex={-1} autoComplete="off" />
              </label>
            </div>
            <label className="block text-sm font-medium text-slate-700">
              Your name
              <input name="name" required maxLength={120} autoComplete="name" className={`${inputClass} mt-1`} />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Mobile number (WhatsApp)
              <input
                name="phone"
                required
                inputMode="tel"
                autoComplete="tel"
                placeholder="0412 345 678"
                maxLength={30}
                className={`${inputClass} mt-1`}
              />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              How can we help? <span className="font-normal text-slate-400">(optional)</span>
              <textarea name="message" rows={3} maxLength={1000} className={`${inputClass} mt-1`} />
            </label>
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" name="consent" value="yes" className="mt-1" />
              <span>
                Yes, {info.business} can also send me offers and updates on WhatsApp. I can reply STOP at any time.
              </span>
            </label>
            <p className="text-xs leading-relaxed text-slate-500">
              {info.business} collects your name, number and message so it can reply to your enquiry on WhatsApp. If
              you don&apos;t give them, we can&apos;t contact you. Messages are sent through WhatsApp (Meta), and your
              details are stored by our customer-management provider; both may hold data outside Australia. You can
              ask to see or correct your details, or make a complaint, as set out in our{" "}
              {safeHttps(info.privacy_url) ? (
                <a href={safeHttps(info.privacy_url)} target="_blank" rel="noopener noreferrer" className="underline">
                  privacy policy
                </a>
              ) : (
                "privacy policy"
              )}
              .
            </p>
            <SubmitButton>Send</SubmitButton>
          </ActionForm>
        )}
      </div>
    </main>
  );
}
