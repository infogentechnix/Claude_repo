import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { clientIp, keyHash, overLimit, signInLimits, type HitStore } from "@/lib/rate-limit";
import { as, bootDb } from "./db-harness";

function dbStore(db: PGlite): HitStore {
  return {
    hit: (hash, max, win) =>
      as(db, "service_role", null, async (q) => {
        const [row] = await q<{ over: boolean }>("select public.hit_rate_limit($1, $2, $3) as over", [hash, max, win]);
        return row.over;
      }),
    clear: (hash) => as(db, "service_role", null, async (q) => void (await q("select public.clear_rate_limit($1)", [hash]))),
  };
}

describe("login rate limit", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await bootDb();
  });

  it("blocks the 6th sign-in attempt for the same email within 15 minutes", async () => {
    const store = dbStore(db);
    const limits = signInLimits("Victim@Example.com", "203.0.113.1");
    const results = [];
    for (let i = 0; i < 6; i++) results.push(await overLimit(store, limits));
    expect(results).toEqual([false, false, false, false, false, true]);
  });

  it("treats email case and spacing as the same account", () => {
    expect(keyHash(signInLimits(" A@B.co ", "x")[0])).toBe(keyHash(signInLimits("a@b.co", "x")[0]));
  });

  it("resets the email counter after a successful sign-in", async () => {
    const store = dbStore(db);
    const limits = signInLimits("reset@example.com", "203.0.113.2");
    for (let i = 0; i < 5; i++) await overLimit(store, limits);
    await store.clear(keyHash(limits[0]));
    expect(await overLimit(store, limits)).toBe(false);
  });

  it("fails closed when the limiter store is down", async () => {
    const broken: HitStore = { hit: async () => Promise.reject(new Error("db down")), clear: async () => {} };
    expect(await overLimit(broken, signInLimits("a@b.co", "1.1.1.1"))).toBe(true);
  });

  it("cannot be called or read by signed-in users or visitors", async () => {
    const hash = keyHash({ scope: "t", value: "t" });
    for (const role of ["anon", "authenticated"] as const) {
      await expect(as(db, role, null, (q) => q("select public.hit_rate_limit($1, 5, 60)", [hash]))).rejects.toThrow();
      await expect(as(db, role, null, (q) => q("select * from private.rate_limit_hits"))).rejects.toThrow();
    }
  });

  it("stores only hashes, never the email or IP", async () => {
    // Read as the database owner: not even service_role can select the table directly.
    const { rows } = await db.query<{ key_hash: string }>("select key_hash from private.rate_limit_hits");
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.key_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("reads the client IP from Cloudflare's header first", () => {
    const h = new Headers({ "cf-connecting-ip": "198.51.100.7", "x-forwarded-for": "10.0.0.1, 10.0.0.2" });
    expect(clientIp(h)).toBe("198.51.100.7");
    expect(clientIp(new Headers({ "x-forwarded-for": "10.0.0.1, 10.0.0.2" }))).toBe("10.0.0.1");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});
