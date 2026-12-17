import { randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, type Page } from "@playwright/test";

// How the journey test gets an account:
//
// 1. Admin mode (SUPABASE_SECRET_KEY and NEXT_PUBLIC_SUPABASE_URL set): a brand
//    new user is registered with Supabase's admin generateLink, which returns
//    the confirmation link instead of emailing it. The test then opens that
//    link like a client clicking it in their inbox. Everything it creates is
//    deleted afterwards.
// 2. Existing-account mode (E2E_EMAIL and E2E_PASSWORD set): signs in to a
//    confirmed account that has no workspace yet. Nothing is deleted.
//
// With neither, the journey is skipped and only the public tests run.

export type TestAccount = {
  email: string;
  password: string;
  /** Path that confirms the email and signs in (admin mode only). */
  confirmPath: string | null;
  cleanup: () => Promise<void>;
};

function admin(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export const journeyConfigured = () =>
  Boolean(admin()) || Boolean(process.env.E2E_EMAIL && process.env.E2E_PASSWORD);

export async function testAccount(): Promise<TestAccount> {
  const supa = admin();
  if (!supa) {
    return {
      email: process.env.E2E_EMAIL!,
      password: process.env.E2E_PASSWORD!,
      confirmPath: null,
      cleanup: async () => undefined,
    };
  }

  const tag = randomBytes(4).toString("hex");
  // example.com never receives mail, and generateLink sends none anyway.
  const email = `e2e-${tag}@example.com`;
  const password = `E2e-${randomBytes(12).toString("base64url")}`;
  const { data, error } = await supa.auth.admin.generateLink({ type: "signup", email, password });
  if (error || !data.user) throw new Error(`Could not register the test user: ${error?.message}`);
  const userId = data.user.id;
  const confirmPath = `/auth/confirm?token_hash=${encodeURIComponent(data.properties.hashed_token)}&type=signup&next=/onboarding`;

  return {
    email,
    password,
    confirmPath,
    cleanup: async () => {
      const { data: memberships } = await supa.from("workspace_members").select("workspace_id").eq("user_id", userId).eq("role", "owner");
      for (const m of memberships ?? []) await supa.from("workspaces").delete().eq("id", m.workspace_id);
      await supa.auth.admin.deleteUser(userId);
    },
  };
}

/** Fills the sign-in form and submits it. */
export async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  // Wait for the server action to finish: either we leave /login or the form shows an error.
  await Promise.race([
    page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 }),
    formError(page).waitFor({ timeout: 30_000 }),
  ]);
}

/** Error text from an ActionForm (Next's route announcer is also role=alert, so match the form's own). */
export const formError = (page: Page) => page.locator("form p.text-red-600");

export async function expectSignedOut(page: Page, path: string) {
  await page.goto(path);
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
}
