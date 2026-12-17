import { expect, test } from "@playwright/test";
import { journeyConfigured, signIn, testAccount, type TestAccount } from "./helpers";

// A new client's first visit, end to end: register (or sign in), set up the
// workspace, see the free trial, try the CRM with demo data, then sign out
// and back in. See helpers.ts for how the account is provided.

test.describe.configure({ mode: "serial" });
test.skip(!journeyConfigured(), "Set SUPABASE_SECRET_KEY + NEXT_PUBLIC_SUPABASE_URL, or E2E_EMAIL + E2E_PASSWORD");

let account: TestAccount;

test.beforeAll(async () => {
  account = await testAccount();
});

test.afterAll(async () => {
  await account?.cleanup();
});

test("registers (or signs in) and lands on workspace setup", async ({ page }) => {
  if (account.confirmPath) {
    // The link a client would click in the confirmation email.
    await page.goto(account.confirmPath);
  } else {
    await signIn(page, account.email, account.password);
  }
  await expect(page).toHaveURL(/\/onboarding/);
  await expect(page.getByRole("heading", { name: "Set up your workspace" })).toBeVisible();
});

test("creates a workspace and sees Getting started", async ({ page }) => {
  await signIn(page, account.email, account.password);
  await expect(page).toHaveURL(/\/onboarding/);
  await page.getByLabel("Business name").fill("E2E Test Co");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByRole("heading", { name: "Getting started" })).toBeVisible();
  await expect(page.getByText("0 of 4 done")).toBeVisible();
});

test("starts on a 14-day free trial", async ({ page }) => {
  await signIn(page, account.email, account.password);
  await page.goto("/billing");
  await expect(page.getByRole("heading", { name: /Free trial · Active/ })).toBeVisible();
  await expect(page.getByText(/1[34] days left · trial ends/)).toBeVisible();
  await expect(page.getByText("Starter")).toBeVisible();
});

test("loads demo data and replies in a demo chat", async ({ page }) => {
  await signIn(page, account.email, account.password);
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Load demo data" }).click();
  await expect(page.getByText("Added 10 demo leads")).toBeVisible();

  await page.goto("/inbox");
  await page.getByText("Priya Sharma").first().click();
  await expect(page.getByText("Demo chat: replies are not sent")).toBeVisible();
  const reply = `Saturday 9am works. See you then! (${Date.now()})`;
  await page.getByPlaceholder("Type a reply…").fill(reply);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("nothing was sent to WhatsApp")).toBeVisible();
  await expect(page.getByText(reply).first()).toBeVisible();

  await page.goto("/contacts");
  await expect(page.getByText("Mei Chen").first()).toBeVisible();
});

test("removes demo data", async ({ page }) => {
  await signIn(page, account.email, account.password);
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Remove demo data" }).click();
  await expect(page.getByText("Removed 10 demo leads")).toBeVisible();
  await page.goto("/contacts");
  await expect(page.getByText("Mei Chen")).toHaveCount(0);
});

test("signs out and back in", async ({ page }) => {
  await signIn(page, account.email, account.password);
  await expect(page).toHaveURL(/\/inbox/);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login|\/$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);

  await signIn(page, account.email, account.password);
  await expect(page).toHaveURL(/\/inbox/);
});
