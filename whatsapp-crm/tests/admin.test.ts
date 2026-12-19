import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { addUser, as, bootDb } from "./db-harness";

const ADMIN = "00000000-0000-0000-0000-0000000000a1";
const OWNER = "00000000-0000-0000-0000-0000000000b1";
const extra = (n: number) => `00000000-0000-0000-0000-0000000002${String(n).padStart(2, "0")}`;

let db: PGlite;

const newWorkspace = (user: string, name: string) =>
  as(db, "authenticated", user, async (q) => (await q<{ id: string }>("select public.create_workspace($1) as id", [name]))[0].id);
const entitlement = (ws: string) =>
  as(db, "authenticated", OWNER, async (q) => (await q<{ e: Record<string, unknown> }>("select public.workspace_entitlement($1) as e", [ws]))[0].e);
const asUser = (user: string, sql: string, params: unknown[] = []) => as(db, "authenticated", user, (q) => q(sql, params));
const server = (sql: string, params: unknown[] = []) => as(db, "service_role", null, (q) => q(sql, params));
const endTrial = (ws: string) => server("update public.workspace_billing set trial_ends_at = now() - interval '1 minute' where workspace_id = $1", [ws]);
const addMember = (ws: string, user: string) =>
  server("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'agent')", [ws, user]);

beforeAll(async () => {
  db = await bootDb();
  await addUser(db, ADMIN, "admin@example.com");
  await addUser(db, OWNER, "owner@example.com");
  for (let i = 1; i <= 20; i++) await addUser(db, extra(i), `x${i}@example.com`);
  // Admins are added by SQL only, as the database owner.
  await db.query("insert into private.platform_admins (user_id) values ($1)", [ADMIN]);
});

describe("platform admin access", () => {
  it("tells each user only whether they themselves are an admin", async () => {
    expect((await asUser(ADMIN, "select public.is_platform_admin() as a"))[0]).toEqual({ a: true });
    expect((await asUser(OWNER, "select public.is_platform_admin() as a"))[0]).toEqual({ a: false });
  });

  it("refuses every admin function to a normal user and to anon", async () => {
    const ws = await newWorkspace(OWNER, "Normal Co");
    await expect(asUser(OWNER, "select * from public.admin_list_workspaces()")).rejects.toThrow(/not allowed/);
    await expect(asUser(OWNER, "select public.admin_set_complimentary($1, 'pro', null, null)", [ws])).rejects.toThrow(/not allowed/);
    await expect(asUser(OWNER, "select public.admin_set_plan_price('starter', 100, null)")).rejects.toThrow(/not allowed/);
    await expect(asUser(OWNER, "select * from public.admin_recent_changes()")).rejects.toThrow(/not allowed/);
    await expect(as(db, "anon", null, (q) => q("select * from public.admin_list_workspaces()"))).rejects.toThrow();
  });

  it("keeps the admin list and audit out of reach of normal users", async () => {
    await expect(asUser(OWNER, "select * from private.platform_admins")).rejects.toThrow();
    await expect(asUser(OWNER, "insert into private.platform_admins (user_id) values ($1)", [OWNER])).rejects.toThrow();
    await expect(asUser(OWNER, "select * from private.platform_audit")).rejects.toThrow();
  });
});

describe("plan prices", () => {
  it("are readable by anyone but written only through the admin function", async () => {
    const rows = await as(db, "anon", null, (q) => q<{ plan: string; amount_cents: number }>("select plan, amount_cents from public.plan_prices order by amount_cents"));
    expect(rows.map((r) => r.amount_cents)).toEqual([4900, 12900, 29900]);
    await expect(asUser(OWNER, "update public.plan_prices set amount_cents = 100")).rejects.toThrow();
    await expect(as(db, "anon", null, (q) => q("update public.plan_prices set amount_cents = 100"))).rejects.toThrow();
  });

  it("lets an admin change a price and logs it", async () => {
    await asUser(ADMIN, "select public.admin_set_plan_price('growth', 9900, 'price_TestNew1')");
    const [row] = await server("select amount_cents, stripe_price_id from public.plan_prices where plan = 'growth'");
    expect(row).toEqual({ amount_cents: 9900, stripe_price_id: "price_TestNew1" });
    const log = await asUser(ADMIN, "select action, detail from public.admin_recent_changes()");
    expect(log[0]).toMatchObject({ action: "plan.price", detail: { plan: "growth", from: 12900, to: 9900 } });
  });

  it("rejects bad amounts and price ids", async () => {
    await expect(asUser(ADMIN, "select public.admin_set_plan_price('pro', 0, null)")).rejects.toThrow();
    await expect(asUser(ADMIN, "select public.admin_set_plan_price('pro', 5000, 'not-a-price')")).rejects.toThrow();
    await expect(asUser(ADMIN, "select public.admin_set_plan_price('gold', 5000, null)")).rejects.toThrow(/unknown plan/);
  });
});

describe("complimentary plans", () => {
  it("make an expired workspace active with that plan's limits", async () => {
    const ws = await newWorkspace(OWNER, "Sister Business");
    await endTrial(ws);
    expect(await entitlement(ws)).toMatchObject({ active: false, complimentary: false });
    await expect(addMember(ws, extra(1))).rejects.toThrow(/plan has ended/);

    await asUser(ADMIN, "select public.admin_set_complimentary($1, 'pro', null, 'Our café')", [ws]);
    expect(await entitlement(ws)).toMatchObject({ plan: "pro", active: true, complimentary: true, seat_limit: 15, link_limit: null });
    await addMember(ws, extra(1));

    const listed = await asUser(ADMIN, "select name, complimentary_plan, complimentary_note, owner_email from public.admin_list_workspaces() where workspace_id = $1", [ws]);
    expect(listed[0]).toEqual({ name: "Sister Business", complimentary_plan: "pro", complimentary_note: "Our café", owner_email: "owner@example.com" });
  });

  it("enforce the complimentary plan's limits, not the trial's", async () => {
    const ws = await newWorkspace(OWNER, "Small Comp");
    await asUser(ADMIN, "select public.admin_set_complimentary($1, 'starter', null, null)", [ws]);
    await addMember(ws, extra(2));
    await expect(addMember(ws, extra(3))).rejects.toThrow(/includes 2 users/);
  });

  it("stop at their end date", async () => {
    const ws = await newWorkspace(OWNER, "Short Comp");
    await endTrial(ws);
    await asUser(ADMIN, "select public.admin_set_complimentary($1, 'growth', now() + interval '1 day', null)", [ws]);
    expect(await entitlement(ws)).toMatchObject({ active: true, complimentary: true });
    await server("update public.workspace_billing set complimentary_until = now() - interval '1 minute' where workspace_id = $1", [ws]);
    expect(await entitlement(ws)).toMatchObject({ active: false, complimentary: false, plan: "trial" });
  });

  it("can be removed, and refuse an end date in the past", async () => {
    const ws = await newWorkspace(OWNER, "Removed Comp");
    await endTrial(ws);
    await expect(asUser(ADMIN, "select public.admin_set_complimentary($1, 'pro', now() - interval '1 day', null)", [ws])).rejects.toThrow(/future/);
    await asUser(ADMIN, "select public.admin_set_complimentary($1, 'pro', null, 'x')", [ws]);
    await asUser(ADMIN, "select public.admin_set_complimentary($1, null, null, null)", [ws]);
    expect(await entitlement(ws)).toMatchObject({ active: false, complimentary: false });
    const [row] = await server("select complimentary_plan, complimentary_note from public.workspace_billing where workspace_id = $1", [ws]);
    expect(row).toEqual({ complimentary_plan: null, complimentary_note: null });
    const audit = await server("select action from public.audit_log where workspace_id = $1 and action like 'billing.%' order by id", [ws]);
    expect(audit.map((r) => (r as { action: string }).action)).toEqual(["billing.complimentary", "billing.complimentary"]);
  });

  it("can't be set by the workspace owner on their own billing row", async () => {
    const ws = await newWorkspace(OWNER, "Sneaky Co");
    await expect(asUser(OWNER, "update public.workspace_billing set complimentary_plan = 'pro' where workspace_id = $1", [ws])).rejects.toThrow();
  });
});
