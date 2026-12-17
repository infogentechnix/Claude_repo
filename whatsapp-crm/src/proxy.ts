import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Refreshes the Supabase session cookie and sends signed-out visitors to the
// login page. This is only an optimistic check: every page and action checks
// the user again on the server (see src/lib/dal.ts).

// /l and /f are the public lead-capture link and form; /privacy and /terms are the legal pages.
const PUBLIC_PATHS = ["/login", "/auth", "/l", "/f", "/privacy", "/terms"];

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return response;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);
  const path = request.nextUrl.pathname;
  // If Supabase falls back to the Site URL, its email link arrives as "/?code=…".
  if (path === "/" && request.nextUrl.searchParams.has("code")) {
    const confirm = request.nextUrl.clone();
    confirm.pathname = "/auth/confirm";
    confirm.search = "";
    confirm.searchParams.set("code", request.nextUrl.searchParams.get("code") ?? "");
    return NextResponse.redirect(confirm);
  }
  // "/" is the public landing page (exact match only; it redirects signed-in users to /inbox).
  const isPublic = path === "/" || PUBLIC_PATHS.some((p) => path === p || path.startsWith(`${p}/`));

  if (!signedIn && !isPublic) {
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.search = "";
    return NextResponse.redirect(login);
  }
  return response;
}

export const config = {
  // Skip static files and the WhatsApp and Stripe webhooks (neither caller is a
  // signed-in user; each webhook checks its sender's signature instead).
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/whatsapp/webhook|api/stripe/webhook|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
