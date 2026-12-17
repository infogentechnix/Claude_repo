import "server-only";
import { z } from "zod";

// Server settings, each validated where it is first needed, so the app can
// sign users in before WhatsApp is connected. A missing or weak secret fails
// with a clear message naming it.

const rules = {
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
  SUPABASE_SECRET_KEY: z.string().min(20),
  ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, "must be 64 hex chars (openssl rand -hex 32)"),
  META_APP_SECRET: z.string().min(16),
  WHATSAPP_VERIFY_TOKEN: z.string().min(16),
  WHATSAPP_GRAPH_VERSION: z.string().regex(/^v[0-9]{1,2}\.[0-9]$/).default("v23.0"),
  // Stripe (subscriptions). Runtime secrets only, never NEXT_PUBLIC_.
  STRIPE_SECRET_KEY: z.string().regex(/^(sk|rk)_(test|live)_[A-Za-z0-9]{16,}$/, "must be a Stripe secret or restricted key"),
  STRIPE_WEBHOOK_SECRET: z.string().regex(/^whsec_[A-Za-z0-9]{16,}$/, "must start with whsec_"),
  // "on" once Stripe Tax is set up with an Australian GST registration.
  STRIPE_AUTOMATIC_TAX: z.enum(["on", "off"]).default("off"),
} as const;

type Rules = typeof rules;
export type Env = { [K in keyof Rules]: z.infer<Rules[K]> };

// Accept Supabase's older key names too.
const ALIASES: Partial<Record<keyof Rules, string>> = {
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  SUPABASE_SECRET_KEY: "SUPABASE_SERVICE_ROLE_KEY",
};

function read<K extends keyof Rules>(name: K): Env[K] {
  const alias = ALIASES[name];
  const raw = process.env[name] ?? (alias ? process.env[alias] : undefined);
  const parsed = rules[name].safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Server setting ${name} is missing or invalid: ${parsed.error.issues[0]?.message}. See .env.example.`);
  }
  return parsed.data as Env[K];
}

/** Lazily validated settings: env().META_APP_SECRET checks only that value. */
export function env(): Env {
  return new Proxy({} as Env, { get: (_, name) => read(name as keyof Rules) });
}
