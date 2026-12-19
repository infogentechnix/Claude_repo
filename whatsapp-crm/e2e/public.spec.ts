import { expect, test } from "@playwright/test";
import { expectSignedOut, formError, signIn } from "./helpers";

// What any visitor can do without an account. Sends no email and creates nothing.

test.describe("visitor", () => {
  test("home page loads and leads to sign-up", async ({ page }) => {
    const res = await page.goto("/");
    expect(res?.status()).toBe(200);
    await page.goto("/login?mode=signup");
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
    await expect(page.getByText("We'll email you a link to confirm your address.")).toBeVisible();
  });

  test("sign-in and sign-up pages link to each other", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
    await page.getByRole("link", { name: /create (an )?account|sign up/i }).first().click();
    await expect(page).toHaveURL(/mode=signup/);
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  });

  test("sign-up rejects a short password on the server too", async ({ page }) => {
    await page.goto("/login?mode=signup");
    await page.getByLabel("Email").fill("nobody@example.com");
    const password = page.getByLabel(/^Password/);
    // Skip the browser's own check to prove the server enforces the rule.
    await password.evaluate((el) => el.removeAttribute("minlength"));
    await password.fill("short1");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(formError(page)).toHaveText("Use at least 10 characters");
  });

  test("wrong password gives one generic message", async ({ page }) => {
    await signIn(page, "nobody-e2e@example.com", "not-the-right-password");
    await expect(formError(page)).toHaveText("Email or password is incorrect, or the email is not confirmed yet.");
    await expect(page).toHaveURL(/\/login/);
  });

  test("forgot-password form is reachable", async ({ page }) => {
    await page.goto("/login?mode=forgot");
    await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
    await expect(page.getByLabel("Email")).toBeVisible();
  });

  test("a bad confirmation link explains what happened", async ({ page }) => {
    await page.goto("/auth/confirm?token_hash=not-a-real-token&type=signup&next=/onboarding");
    await expect(page).toHaveURL(/\/login\?error=link/);
    await expect(page.getByRole("alert").filter({ hasText: "That link has expired" })).toBeVisible();
  });

  for (const path of ["/dashboard", "/inbox", "/contacts", "/pipeline", "/capture", "/billing", "/settings", "/onboarding", "/admin"]) {
    test(`${path} needs sign-in`, async ({ page }) => {
      await expectSignedOut(page, path);
    });
  }

  test("privacy policy and terms are public and linked", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("navigation", { name: "Legal" }).getByRole("link", { name: "Privacy" }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole("heading", { level: 1, name: "Privacy policy" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Overseas storage" })).toBeVisible();

    const res = await page.goto("/terms");
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "Terms of service" })).toBeVisible();
    await expect(page.getByText(/Starter A\$49, Growth A\$129, Pro A\$299/)).toBeVisible();

    await page.goto("/login?mode=signup");
    await expect(page.getByRole("link", { name: "terms" })).toHaveAttribute("href", "/terms");
    await expect(page.getByRole("link", { name: "privacy policy" })).toHaveAttribute("href", "/privacy");
  });

  test("unknown lead links are not found", async ({ page }) => {
    const res = await page.goto("/f/ZZZZZZ");
    expect(res?.status()).toBe(404);
  });
});
