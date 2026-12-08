"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { userClient } from "@/lib/supabase/server";
import type { ActionState } from "./types";

const credentials = z.object({
  email: z.email().max(254),
  password: z.string().min(10, "Use at least 10 characters").max(128),
});

export async function signIn(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = credentials.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: "Enter a valid email and password." };
  const supabase = await userClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  // One message for every failure, so the form does not reveal which emails exist.
  if (error) return { error: "Email or password is incorrect, or the email is not confirmed yet." };
  redirect("/inbox");
}

export async function signUp(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = credentials.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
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
