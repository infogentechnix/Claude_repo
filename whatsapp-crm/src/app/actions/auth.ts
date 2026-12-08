"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { clientIp, keyHash, overLimit, signInLimits, signUpLimits, type HitStore } from "@/lib/rate-limit";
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
  const { data, error } = await supabase.auth.signUp(parsed.data);
  if (error) return { error: "Could not sign up. Try another email or a stronger password." };
  if (!data.session) return { ok: "Check your inbox to confirm your email, then sign in." };
  redirect("/onboarding");
}

export async function signOut() {
  const supabase = await userClient();
  await supabase.auth.signOut();
  redirect("/login");
}
