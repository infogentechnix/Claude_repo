import { NextResponse, type NextRequest } from "next/server";
import { CODE_PATTERN, prefillWithRef, waMeUrl } from "@/lib/capture";
import { adminClient } from "@/lib/supabase/server";

// Public tracked link (QR codes and website buttons point here): counts the
// click, then opens WhatsApp with the message and its [ref CODE] tag.
export async function GET(_: NextRequest, ctx: RouteContext<"/l/[code]">) {
  const { code } = await ctx.params;
  const upper = code.toUpperCase();
  if (!CODE_PATTERN.test(upper)) return new NextResponse("Link not found", { status: 404 });

  const { data, error } = await adminClient().rpc("lead_link_open", { p_code: upper });
  if (error || !data?.ok) return new NextResponse("This link is no longer active.", { status: 404 });

  const res = NextResponse.redirect(waMeUrl(data.wa_number, prefillWithRef(data.prefill ?? "", upper)), 302);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}
