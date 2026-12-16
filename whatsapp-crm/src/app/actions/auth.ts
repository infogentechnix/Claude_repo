"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { confirmUrl, siteOrigin } from "@/lib/auth-links";
import { clientIp, keyHash, overLimit, resetLimits, signInLimits, signUpLimits, type HitStore } from "@/lib/rate-limit";
import { adminClient, userClient } from "@/lib/supabase/server";
import type { ActionState } from "./types";

const credentials = z.object({
  email: z.email().max(254),
  password: z.string().min(10, "Use at least 10 characters").max(128),
});

const TOO_MANY = "Too many attempts. Wait 15 minutes and try again.";

function limiterStore(): HitStore {
  const admin = adminClient();
  return {
    async hit(hash, max, windowSeconds) {
      const { data, error } = await admin.rpc("hit_rate_limit", {
        p_key_hash: hash,
        p_max: max,
        p_window_seconds: windowSeconds,
      });
      if (error) throw error;
      return data === true;
    },
    async clear(hash) {
      const { error } = await admin.rpc("clear_rate_limit", { p_key_hash: hash });
      if (error) throw error;
    },
  };
}

export async function signIn(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = credentials.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: "Enter a valid email and password." };

  const store = limiterStore();
  const limits = signInLimits(parsed.data.email, clientIp(await headers()));
  if (await overLimit(store, limits)) return { error: TOO_MANY };

  const supabase = await userClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  // One message for every failure, so the form does not reveal which emails exist.
  if (error) return { error: "Email or password is incorrect, or the email is not confirmed yet." };
  // A successful sign-in resets the per-email counter (the per-IP one keeps counting).
  await store.clear(keyHash(limits[0])).catch(() => undefined);
  redirect("/inbox");
}

export async function signUp(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = credentials.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input" };

  if (await overLimit(limiterStore(), signUpLimits(clientIp(await headers())))) {
    return { error: "Too many sign-ups from your network. Try again in an hour." };
  }

  const supabase = await userClient();
  const emailRedirectTo = confirmUrl(siteOrigin(process.env.SITE_URL, await headers()), "/onboarding");
  const { data, error } = await supabase.auth.signUp({ ...parsed.data, options: { emailRedirectTo } });
  if (error) return { error: "Could not sign up. Try another email or a stronger password." };
  if (!data.session) return { ok: "Check your inbox to confirm your email, then sign in." };
  redirect("/onboarding");
}

const RESET_SENT = "If that email has an account, we've sent a link to reset the password. Open it in this browser.";

export async function requestPasswordReset(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = z.object({ email: z.email().max(254) }).safeParse({ email: form.get("email") });
  if (!parsed.success) return { error: "Enter a valid email." };

  const h = await headers();
  if (await overLimit(limiterStore(), resetLimits(parsed.data.email, clientIp(h)))) return { error: TOO_MANY };

  const supabase = await userClient();
  const redirectTo = confirmUrl(siteOrigin(process.env.SITE_URL, h), "/reset-password");
  // The same answer whether or not the address has an account, so the form
  // does not reveal who uses the app. Supabase errors are not shown either.
  await supabase.auth.resetPasswordForEmail(parsed.data.email, { redirectTo });
  return { ok: RESET_SENT };
}

const newPassword = z
  .object({
    password: z.string().min(10, "Use at least 10 characters").max(128),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { message: "The two passwords do not match." });

export async function updatePassword(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = newPassword.safeParse({ password: form.get("password"), confirm: form.get("confirm") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid password" };

  const supabase = await userClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { error: "Your reset link has expired. Request a new one from the sign-in page." };

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error?.code === "same_password") return { error: "Choose a password you have not used here before." };
  if (error?.code === "weak_password") return { error: "That password is too weak. Try a longer one." };
  if (error) return { error: "Could not change the password. Request a new reset link and try again." };
  redirect("/inbox");
}

export async function signOut() {
  const supabase = await userClient();
  await supabase.auth.signOut();
  redirect("/login");
}
