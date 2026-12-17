import { headers } from "next/headers";
import { Suspense } from "react";
import QRCode from "qrcode";
import { createLeadLink, deleteLeadLink, updateLeadLink } from "@/app/actions/capture";
import { ActionForm, SubmitButton } from "@/components/forms";
import { inputClass } from "@/components/styles";
import { siteOrigin } from "@/lib/auth-links";
import { linkSources, websiteSnippet } from "@/lib/capture";
import { canManage, requireSession } from "@/lib/dal";
import { label } from "@/lib/leads";
import { userClient } from "@/lib/supabase/server";

type Link = {
  id: string;
  code: string;
  name: string;
  source: string;
  source_detail: string | null;
  wa_number: string;
  prefill: string;
  form_enabled: boolean;
  form_heading: string | null;
  privacy_url: string | null;
  active: boolean;
  clicks: number;
  form_submissions: number;
};

const qrDataUri = async (url: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(await QRCode.toString(url, { type: "svg", margin: 1 }))}`;

function LinkFields({ link, defaultNumber }: { link?: Link; defaultNumber: string }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <input name="name" required maxLength={80} defaultValue={link?.name} placeholder="Name, e.g. Shop window QR" aria-label="Link name" className={inputClass} />
      <select name="source" defaultValue={link?.source ?? "qr_code"} aria-label="Lead source" className={inputClass}>
        {Object.entries(linkSources).map(([v, l]) => (
          <option key={v} value={v}>
            Source: {l}
          </option>
        ))}
      </select>
      <input name="sourceDetail" maxLength={120} defaultValue={link?.source_detail ?? ""} placeholder="Campaign (optional), e.g. Summer flyer" aria-label="Campaign" className={inputClass} />
      <input name="waNumber" required maxLength={30} defaultValue={link?.wa_number ?? defaultNumber} placeholder="Your WhatsApp number, e.g. 0412 345 678" aria-label="Business WhatsApp number" className={inputClass} />
      <input name="prefill" maxLength={250} defaultValue={link?.prefill ?? "Hi, I'd like to know more"} placeholder="Message the customer starts with" aria-label="Pre-filled message" className={`${inputClass} sm:col-span-2`} />
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" name="formEnabled" defaultChecked={link?.form_enabled ?? false} /> Also offer a lead form (for people who prefer to leave their details)
      </label>
      <input name="formHeading" maxLength={120} defaultValue={link?.form_heading ?? ""} placeholder="Form heading (optional), e.g. Get a free quote" aria-label="Form heading" className={inputClass} />
      <input name="privacyUrl" type="url" maxLength={300} defaultValue={link?.privacy_url ?? ""} placeholder="https://your-site.com.au/privacy (needed for the form)" aria-label="Privacy policy link" className={inputClass} />
      {link && (
        <label className="flex items-center gap-2 text-sm">
          <input type="hidden" name="active" value="off" />
          <input type="checkbox" name="active" defaultChecked={link.active} /> Active
        </label>
      )}
    </div>
  );
}

async function LinkCard({ link, origin, leads, won, manager, defaultNumber }: { link: Link; origin: string; leads: number; won: number; manager: boolean; defaultNumber: string }) {
  const publicUrl = `${origin}/l/${link.code}`;
  const formUrl = `${origin}/f/${link.code}`;
  const qr = await qrDataUri(publicUrl);
  return (
    <article className="rounded-lg border bg-white p-4">
      <div className="flex flex-wrap items-start gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- a data: URI, nothing to optimise */}
        <img src={qr} alt={`QR code for ${link.name}`} width={112} height={112} className="rounded border" />
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="font-medium">
            {link.name} {!link.active && <span className="ml-1 rounded bg-slate-200 px-1.5 text-xs text-slate-600">Paused</span>}
          </h2>
          <p className="text-xs text-slate-500">
            {label(linkSources, link.source)}
            {link.source_detail ? ` · ${link.source_detail}` : ""} · code {link.code}
          </p>
          <dl className="flex gap-4 pt-1 text-sm">
            <div><dt className="text-xs text-slate-500">Clicks</dt><dd className="font-semibold">{link.clicks}</dd></div>
            <div><dt className="text-xs text-slate-500">Form sign-ups</dt><dd className="font-semibold">{link.form_submissions}</dd></div>
            <div><dt className="text-xs text-slate-500">Leads</dt><dd className="font-semibold">{leads}</dd></div>
            <div><dt className="text-xs text-slate-500">Won</dt><dd className="font-semibold">{won}</dd></div>
          </dl>
        </div>
      </div>

      <div className="mt-3 space-y-2 text-sm">
        <p>
          WhatsApp link: <code className="break-all rounded bg-slate-100 px-1">{publicUrl}</code>{" "}
          <a href={`/capture/qr/${link.id}`} className="text-emerald-700 underline">Download QR (SVG)</a>
        </p>
        {link.form_enabled && (
          <p>
            Lead form: <code className="break-all rounded bg-slate-100 px-1">{formUrl}</code>{" "}
            <a href={`/capture/qr/${link.id}?target=form`} className="text-emerald-700 underline">Download form QR</a>
          </p>
        )}
        <details>
          <summary className="cursor-pointer text-slate-600">Website button code</summary>
          <p className="mt-1 text-xs text-slate-500">Paste this into your website where the button should appear.</p>
          <textarea readOnly rows={5} value={websiteSnippet(publicUrl)} aria-label="Website button HTML" className={`${inputClass} mt-1 font-mono text-xs`} />
        </details>
        {manager && (
          <details>
            <summary className="cursor-pointer text-slate-600">Edit</summary>
            <ActionForm action={updateLeadLink} className="mt-2 space-y-2">
              <input type="hidden" name="id" value={link.id} />
              <LinkFields link={link} defaultNumber={defaultNumber} />
              <SubmitButton>Save</SubmitButton>
            </ActionForm>
            <form action={deleteLeadLink} className="mt-2">
              <input type="hidden" name="id" value={link.id} />
              <SubmitButton variant="danger">Delete link</SubmitButton>
            </form>
          </details>
        )}
      </div>
    </article>
  );
}

async function Capture() {
  const session = await requireSession();
  const manager = canManage(session.role);
  const supabase = await userClient();
  const [{ data: links }, { data: attributed }, { data: account }] = await Promise.all([
    supabase.from("lead_links").select("*").eq("workspace_id", session.workspaceId).order("created_at", { ascending: false }).limit(100),
    supabase.from("contacts").select("lead_link_id, lead_status").eq("workspace_id", session.workspaceId).not("lead_link_id", "is", null).limit(5000),
    supabase
      .from("whatsapp_accounts")
      .select("display_phone")
      .eq("workspace_id", session.workspaceId)
      .eq("is_demo", false)
      .limit(1)
      .maybeSingle(),
  ]);
  const counts = new Map<string, { leads: number; won: number }>();
  for (const c of attributed ?? []) {
    const n = counts.get(c.lead_link_id) ?? { leads: 0, won: 0 };
    counts.set(c.lead_link_id, { leads: n.leads + 1, won: n.won + (c.lead_status === "won" ? 1 : 0) });
  }
  const origin = siteOrigin(process.env.SITE_URL, await headers());
  const defaultNumber = account?.display_phone ?? "";

  return (
    <div className="space-y-4">
      <p className="max-w-2xl text-sm text-slate-600">
        Each link opens a WhatsApp chat with your business. The first message carries a short code, so the new contact is
        credited to the right source and campaign automatically. Use the QR on signs and flyers, the button on your website,
        or the lead form for people who&apos;d rather leave their details.
      </p>
      {manager && (
        <details className="rounded-lg border bg-white p-4" open={(links ?? []).length === 0}>
          <summary className="cursor-pointer text-sm font-medium">New link</summary>
          <ActionForm action={createLeadLink} className="mt-3 space-y-2">
            <LinkFields defaultNumber={defaultNumber} />
            <SubmitButton>Create link</SubmitButton>
          </ActionForm>
        </details>
      )}
      {(links ?? []).length === 0 && <p className="text-sm text-slate-500">No links yet.</p>}
      {((links ?? []) as Link[]).map((l) => (
        <LinkCard key={l.id} link={l} origin={origin} manager={manager} defaultNumber={defaultNumber} {...(counts.get(l.id) ?? { leads: 0, won: 0 })} />
      ))}
    </div>
  );
}

export default function CapturePage() {
  return (
    <div className="h-full overflow-y-auto p-6">
      <h1 className="mb-4 text-xl font-semibold">Lead capture</h1>
      <Suspense fallback={<p className="text-sm text-slate-500">Loading…</p>}>
        <Capture />
      </Suspense>
    </div>
  );
}
