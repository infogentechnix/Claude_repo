import { afterEach, describe, expect, it, vi } from "vitest";
import { env } from "@/lib/env";

afterEach(() => vi.unstubAllEnvs());

describe("env", () => {
  it("validates only the setting that is read", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.supabase.co");
    vi.stubEnv("META_APP_SECRET", "");
    expect(env().NEXT_PUBLIC_SUPABASE_URL).toBe("https://x.supabase.co");
    expect(() => env().META_APP_SECRET).toThrow(/META_APP_SECRET/);
  });
  it("rejects a weak encryption key and accepts the legacy Supabase key name", () => {
    vi.stubEnv("ENCRYPTION_KEY", "abc");
    expect(() => env().ENCRYPTION_KEY).toThrow(/64 hex/);
    vi.stubEnv("SUPABASE_SECRET_KEY", undefined as unknown as string);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "legacy-service-role-key-value");
    expect(env().SUPABASE_SECRET_KEY).toBe("legacy-service-role-key-value");
  });
  it("defaults the Graph API version", () => {
    vi.stubEnv("WHATSAPP_GRAPH_VERSION", undefined as unknown as string);
    expect(env().WHATSAPP_GRAPH_VERSION).toBe("v23.0");
  });
});
