import { NextResponse, type NextRequest } from "next/server";
import QRCode from "qrcode";
import { z } from "zod";
import { siteOrigin } from "@/lib/auth-links";
import { requireSession } from "@/lib/dal";
import { userClient } from "@/lib/supabase/server";

// Downloads a link's QR code as SVG (print-ready, scales to any size).
// ?target=form gives the lead form's QR instead of the WhatsApp link's.
export async function GET(request: NextRequest, ctx: RouteContext<"/capture/qr/[id]">) {
  const session = await requireSession();
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return new NextResponse("Not found", { status: 404 });

  const supabase = await userClient();
  const { data: link } = await supabase
    .from("lead_links")
    .select("code, name, form_enabled")
    .eq("id", id)
    .eq("workspace_id", session.workspaceId)
    .maybeSingle();
  if (!link) return new NextResponse("Not found", { status: 404 });

  const form = request.nextUrl.searchParams.get("target") === "form" && link.form_enabled;
  const url = `${siteOrigin(process.env.SITE_URL, request.headers)}/${form ? "f" : "l"}/${link.code}`;
  const svg = await QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 2 });
  const file = `${link.name.replace(/[^\w-]+/g, "-").slice(0, 40) || "qr"}-${form ? "form" : "whatsapp"}.svg`;
  return new NextResponse(svg, {
    headers: {
      "Content-Type": "image/svg+xml",
      "Content-Disposition": `attachment; filename="${file}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
