import "server-only";
import type { HitStore } from "@/lib/rate-limit";
import { adminClient } from "./server";

/** Rate-limit counters kept in Postgres (hit_rate_limit / clear_rate_limit). */
export function limiterStore(): HitStore {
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
