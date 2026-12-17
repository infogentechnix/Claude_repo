import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { addUser, as, bootDb } from "./db-harness";

const OWNER = "00000000-0000-0000-0000-0000000000e1";
const OTHER = "00000000-0000-0000-0000-0000000000f1";
const extra = (n: number) => `00000000-0000-0000-0000-0000000001${String(n).padStart(2, "0")}`;

let db: PGlite;

type Ent = Record<string, unknown>;

const newWorkspace = (user: string, name: string) =>
  as(db, "authenticated", user, async (q) => (await q<{ id: string }>("select public.create_workspace($1) as id", [name]))[0].id);

const entitlement = (ws: string, user = OWNER) =>
  as(db, "authenticated", user, async (q) => (await q<{ e: Ent }>("select public.workspace_entitlement($1) as e", [ws]))[0].e);

const server = (sql: string, params: unknown[] = []) => as(db, "service_role", null, (q) => q(sql, params));

// One Stripe customer per workspace, as in production.
const customers = new Map<string, string>();
const customerFor = (ws: string) => customers.get(ws) ?? customers.set(ws, `cus_T${customers.size + 1}`).get(ws)!;
const sync = (ws: string, sub: string, plan: string, status: string, trialEnd: string | null = null) =>
  server("select public.billing_sync($1, $2, $3, $4, $5, $6::timestamptz, now() + interval '30 days', false)", [
    ws, customerFor(ws), sub, plan, status, trialEnd,
  ]);

const addMember = (ws: string, user: string) =>
  server("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'agent')", [ws, user]);

const addLink = (ws: string, code: string, user = OWNER) =>
  as(db, "authenticated", user, (q) =>
    q("insert into public.lead_links (workspace_id, code, name, source, wa_number) values ($1, $2, 'L', 'qr_code', '61400000000')", [ws, code]),
  );

const endTrial = (ws: string) => server("update public.workspace_billing set trial_ends_at = now() - interval '1 minute' where workspace_id = $1", [ws]);

beforeAll(async () => {
  db = await bootDb();
  await addUser(db, OWNER, "owner@example.com");
  await addUser(db, OTHER, "other@example.com");
  for (let i = 1; i <= 20; i++) await addUser(db, extra(i), `u${i}@example.com`);
});

describe("trial", () => {
  it("starts a 14-day trial with Growth limits for every new workspace", async () => {
    const ws = await newWorkspace(OWNER, "Trial Co");
    const e = await entitlement(ws);
    expect(e).toMatchObject({ plan: "trial", status: "trialing", active: true, seat_limit: 5, link_limit: 20, seats_used: 1, has_subscription: false });
    const days = (new Date(e.trial_ends_at as string).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(13.9);
    expect(days).toBeLessThanOrEqual(14);
  });

  it("is hidden from other workspaces and read-only to members", async () => {
    const ws = await newWorkspace(OWNER, "Private Co");
    expect(await entitlement(ws, OTHER)).toBeNull();
    const seen = await as(db, "authenticated", OTHER, (q) => q("select * from public.workspace_billing where workspace_id = $1", [ws]));
    expect(seen).toHaveLength(0);
    await expect(
      as(db, "authenticated", OWNER, (q) => q("update public.workspace_billing set status = 'active' where workspace_id = $1", [ws])),
    ).rejects.toThrow(/permission denied/);
    await expect(
      as(db, "authenticated", OWNER, (q) => q("select public.billing_sync($1,'cus_X','sub_X','pro','active',null,null,false)", [ws])),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("after the trial without a plan", () => {
  it("blocks new links, new people and replies, but still stores inbound messages and STOP confirmations", async () => {
    const ws = await newWorkspace(OWNER, "Lapsed Co");
    await server("insert into public.whatsapp_accounts (workspace_id, phone_number_id, waba_id) values ($1,'910001','920001')", [ws]);
    await endTrial(ws);
    expect(await entitlement(ws)).toMatchObject({ active: false });

    await expect(addLink(ws, "LAPSE2")).rejects.toThrow(/trial or plan has ended/);
    await expect(addMember(ws, extra(1))).rejects.toThrow(/trial or plan has ended/);

    const r = (await server("select public.ingest_inbound('910001','61400000123','Ana','wamid.L1','text','Hello',now(),null) as r"))[0] as { r: { conversation_id?: string } };
    const conv = (await server("select id from public.conversations where workspace_id = $1", [ws]))[0] as { id: string };
    expect(r).toBeTruthy();
    const outbound = (sentBy: string | null, wamid: string) =>
      server(
        "insert into public.messages (workspace_id, conversation_id, direction, type, body, status, wamid, sent_by) values ($1,$2,'out','text','x','sent',$3,$4)",
        [ws, conv.id, wamid, sentBy],
      );
    await expect(outbound(OWNER, "wamid.O1")).rejects.toThrow(/keep replying/);
    await outbound(null, "wamid.O2"); // system message (STOP confirmation) still allowed
  });
});

describe("plan limits", () => {
  it("caps users and links per plan", async () => {
    const ws = await newWorkspace(OWNER, "Starter Co");
    await sync(ws, "sub_STARTER1", "starter", "active");
    expect(await entitlement(ws)).toMatchObject({ plan: "starter", active: true, seat_limit: 2, link_limit: 3 });

    await addMember(ws, extra(2));
    await expect(addMember(ws, extra(3))).rejects.toThrow(/includes 2 users/);
    for (const code of ["STAA22", "STAB22", "STAC22"]) await addLink(ws, code);
    await expect(addLink(ws, "STAD22")).rejects.toThrow(/includes 3 lead links/);

    await sync(ws, "sub_STARTER1", "pro", "active"); // upgrade
    await addMember(ws, extra(3));
    await addLink(ws, "STAD22");
    expect(await entitlement(ws)).toMatchObject({ plan: "pro", seat_limit: 15, link_limit: null, seats_used: 3, links_used: 4 });
  });
});

describe("Stripe sync", () => {
  it("keeps access while a payment is retried and removes it when the subscription is canceled", async () => {
    const ws = await newWorkspace(OWNER, "Sync Co");
    await sync(ws, "sub_SYNC1", "growth", "past_due");
    expect(await entitlement(ws)).toMatchObject({ active: true, status: "past_due" });
    await sync(ws, "sub_SYNC1", "growth", "canceled");
    expect(await entitlement(ws)).toMatchObject({ active: false, status: "canceled", plan: "growth" });
  });

  it("uses Stripe's trial end when the subscription is trialing", async () => {
    const ws = await newWorkspace(OWNER, "Card Trial Co");
    await sync(ws, "sub_TRIAL1", "growth", "trialing", "2099-01-01T00:00:00Z");
    expect(await entitlement(ws)).toMatchObject({ active: true, plan: "growth", has_subscription: true });
    expect(new Date((await entitlement(ws)).trial_ends_at as string).getUTCFullYear()).toBe(2099);
  });

  it("ignores an old subscription ending after a newer one started", async () => {
    const ws = await newWorkspace(OWNER, "Switch Co");
    await sync(ws, "sub_NEW1", "pro", "active");
    await sync(ws, "sub_OLD1", "starter", "canceled");
    expect(await entitlement(ws)).toMatchObject({ plan: "pro", status: "active" });
  });

  it("refuses a subscription from another customer", async () => {
    const ws = await newWorkspace(OWNER, "Cust Co");
    customers.set(ws, "cus_OWN1");
    await server("select public.billing_set_customer($1, 'cus_OWN1')", [ws]);
    customers.set(ws, "cus_NOTOWN1");
    await expect(server("select public.billing_set_customer($1, 'cus_OTHER1')", [ws])).rejects.toThrow(/different Stripe customer/);
    await expect(sync(ws, "sub_C1", "pro", "active")).rejects.toThrow(/does not match/);
  });

  it("records each change in the audit log", async () => {
    const ws = await newWorkspace(OWNER, "Audit Co");
    await sync(ws, "sub_AUD1", "growth", "active");
    const rows = await server("select detail from public.audit_log where workspace_id = $1 and action = 'billing.sync'", [ws]);
    expect(rows).toHaveLength(1);
  });
});

describe("rollback script", () => {
  it("removes 0008 cleanly and the app works without limits again", async () => {
    const { readFileSync } = await import("node:fs");
    const path = await import("node:path");
    const rb = await bootDb();
    await addUser(rb, OWNER, "owner@example.com");
    const ws = await as(rb, "authenticated", OWNER, async (q) => (await q<{ id: string }>("select public.create_workspace('RB') as id"))[0].id);
    await rb.exec(readFileSync(path.resolve(__dirname, "../supabase/rollback/0008_billing_down.sql"), "utf8"));
    expect(((await rb.query("select to_regclass('public.workspace_billing') as t")).rows[0] as { t: unknown }).t).toBeNull();
    await as(rb, "authenticated", OWNER, (q) =>
      q("insert into public.lead_links (workspace_id, code, name, source, wa_number) values ($1,'RBRB22','L','qr_code','61400000000')", [ws]),
    );
    await as(rb, "authenticated", OWNER, (q) => q("select public.create_workspace('After')"));
  });
});
