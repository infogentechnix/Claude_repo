import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { isEmailOtpType, safeNext } from "@/lib/auth-links";
import { userClient } from "@/lib/supabase/server";

// Where Supabase's emailed links land (sign-up confirmation, password reset).
// It swaps the one-time code for a session cookie, then opens the next page.
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const next = safeNext(params.get("next"));
  const code = params.get("code");
  const tokenHash = params.get("token_hash");
  const type = params.get("type");

  const supabase = await userClient();
  let ok = false;
  if (code) {
    ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  } else if (tokenHash && isEmailOtpType(type)) {
    ok = !(await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error;
  }
  redirect(ok ? next : "/login?error=link");
}
