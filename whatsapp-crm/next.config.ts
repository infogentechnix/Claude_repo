import { readFileSync } from "node:fs";
import type { NextConfig } from "next";

// The two public Supabase values live once, in wrangler.jsonc "vars" (no
// .env file is committed). NEXT_PUBLIC_* must be known at build time, so read
// them from there unless the build environment already sets them.
function wranglerVars(): Record<string, string> {
  try {
    const text = readFileSync(new URL("./wrangler.jsonc", import.meta.url), "utf8");
    const json = text.replace(/^\s*\/\/.*$/gm, ""); // full-line comments only
    return (JSON.parse(json).vars ?? {}) as Record<string, string>;
  } catch {
    return {};
  }
}
const vars = wranglerVars();
const publicEnv = {
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? vars.NEXT_PUBLIC_SUPABASE_URL ?? "",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? vars.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
};

const supabase = publicEnv.NEXT_PUBLIC_SUPABASE_URL;
const supabaseWs = supabase.replace(/^https:/, "wss:");

// Next.js streams inline bootstrap scripts, so script-src keeps 'unsafe-inline'
// (a per-request nonce would force every page dynamic). Everything else is
// locked to this site and the Supabase project.
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self' ${supabase} ${supabaseWs}`.trim(),
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  // Cache Components are not yet supported by OpenNext on Cloudflare (the
  // Worker hangs on prerendered shells), and every CRM page is per-user anyway.
  cacheComponents: false,
  poweredByHeader: false,
  env: publicEnv,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
