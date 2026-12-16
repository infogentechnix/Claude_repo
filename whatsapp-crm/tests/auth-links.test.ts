import { describe, expect, it } from "vitest";
import { confirmUrl, isEmailOtpType, safeNext, siteOrigin } from "@/lib/auth-links";
import { resetLimits } from "@/lib/rate-limit";

describe("auth links", () => {
  it("only follows known in-app pages after a link", () => {
    expect(safeNext("/reset-password")).toBe("/reset-password");
    expect(safeNext("/onboarding")).toBe("/onboarding");
    expect(safeNext("https://evil.example/")).toBe("/inbox");
    expect(safeNext("//evil.example")).toBe("/inbox");
    expect(safeNext("/settings/../../x")).toBe("/inbox");
    expect(safeNext(null)).toBe("/inbox");
  });

  it("builds the confirm link on the configured site", () => {
    expect(confirmUrl("https://crm.example.com", "/reset-password")).toBe(
      "https://crm.example.com/auth/confirm?next=%2Freset-password",
    );
  });

  it("prefers the configured site URL over request headers", () => {
    const h = new Headers({ host: "attacker.example", "x-forwarded-proto": "https" });
    expect(siteOrigin("https://crm.example.com/", h)).toBe("https://crm.example.com");
    expect(siteOrigin(undefined, new Headers({ host: "localhost:3000", "x-forwarded-proto": "http" }))).toBe(
      "http://localhost:3000",
    );
    expect(siteOrigin("not a url", new Headers({ host: "a.example" }))).toBe("https://a.example");
  });

  it("accepts only Supabase email link types", () => {
    expect(isEmailOtpType("recovery")).toBe(true);
    expect(isEmailOtpType("signup")).toBe(true);
    expect(isEmailOtpType("sms")).toBe(false);
    expect(isEmailOtpType(null)).toBe(false);
  });

  it("limits reset emails per address and per network", () => {
    const [byEmail, byIp] = resetLimits(" Me@Example.com ", "203.0.113.9");
    expect(byEmail).toMatchObject({ scope: "reset:email", value: "me@example.com", max: 3, windowSeconds: 3600 });
    expect(byIp).toMatchObject({ scope: "reset:ip", value: "203.0.113.9", max: 10, windowSeconds: 3600 });
  });
});
