import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { addUser, as, bootDb } from "./db-harness";

const OWNER = "00000000-0000-0000-0000-0000000000d1";
const AGENT = "00000000-0000-0000-0000-0000000000d2";
const OUTSIDER = "00000000-0000-0000-0000-0000000000d3";

let db: PGlite;
let ws: string;

const run = <T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []) =>
  as(db, "authenticated", user, (q) => q<T>(sql, params));
const server = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  as(db, "service_role", null, (q) => q<T>(sql, params));
const one = async <T,>(user: string, sql: string, params: unknown[] = []) => (await run<T>(user, sql, params))[0];

beforeAll(async () => {
  db = await bootDb();
  await addUser(db, OWNER, "owner@example.com");
  await addUser(db, AGENT, "agent@example.com");
  await addUser(db, OUTSIDER, "out@example.com");
  ws = (await one<{ id: string }>(OWNER, "select public.create_workspace('Demo Co') as id")).id;
  await server("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'agent')", [ws, AGENT]);
});

describe("demo data", () => {
  it("only owners and admins can load it", async () => {
    await expect(run(AGENT, "select public.load_demo_data($1)", [ws])).rejects.toThrow(/owner or an admin/);
    await expect(run(OUTSIDER, "select public.load_demo_data($1)", [ws])).rejects.toThrow(/owner or an admin/);
  });

  it("loads ten leads with chats on one demo number", async () => {
    const { n } = await one<{ n: number }>(OWNER, "select public.load_demo_data($1) as n", [ws]);
    expect(n).toBe(10);
    const counts = await one<{ contacts: number; convs: number; msgs: number; accounts: number }>(
      OWNER,
      `select (select count(*)::int from public.contacts where workspace_id = $1 and is_demo) contacts,
              (select count(*)::int from public.conversations where workspace_id = $1) convs,
              (select count(*)::int from public.messages where workspace_id = $1) msgs,
              (select count(*)::int from public.whatsapp_accounts where workspace_id = $1 and is_demo) accounts`,
      [ws],
    );
    expect(counts).toMatchObject({ contacts: 10, convs: 10, accounts: 1 });
    expect(counts.msgs).toBeGreaterThan(20);
  });

  it("uses only ACMA fictional numbers and fills the pipeline realistically", async () => {
    const rows = await run<{ wa_id: string; lead_status: string; opted_out: boolean; first_response_at: string | null }>(
      OWNER,
      "select wa_id, lead_status, opted_out, first_response_at from public.contacts where workspace_id = $1 and is_demo",
      [ws],
    );
    for (const r of rows) expect(r.wa_id).toMatch(/^6149157\d{4}$/);
    expect(rows.filter((r) => r.lead_status === "won")).toHaveLength(2);
    expect(rows.filter((r) => r.lead_status === "lost")).toHaveLength(1);
    expect(rows.filter((r) => r.opted_out)).toHaveLength(1);
    expect(rows.filter((r) => r.first_response_at).length).toBeGreaterThan(5);
    const unread = await one<{ n: number }>(OWNER, "select count(*)::int n from public.conversations where workspace_id = $1 and unread_count > 0", [ws]);
    expect(unread.n).toBeGreaterThan(3);
  });

  it("cannot be loaded twice", async () => {
    await expect(run(OWNER, "select public.load_demo_data($1)", [ws])).rejects.toThrow(/already loaded/);
  });

  it("members cannot mark their own contacts as demo", async () => {
    await expect(
      run(OWNER, "insert into public.contacts (workspace_id, wa_id, is_demo) values ($1, '61400111222', true)", [ws]),
    ).rejects.toThrow(/permission denied/);
    await expect(run(OWNER, "update public.contacts set is_demo = false where workspace_id = $1", [ws])).rejects.toThrow(
      /permission denied/,
    );
  });

  it("records replies in demo chats without sending anything, for any member", async () => {
    const conv = await one<{ id: string }>(
      AGENT,
      "select v.id from public.conversations v join public.contacts c on c.id = v.contact_id where c.name = 'Priya Sharma'",
    );
    await run(AGENT, "select public.demo_reply($1, 'text', 'Yes, 9am works!')", [conv.id]);
    const last = await one<{ body: string; status: string; sent_by: string; wamid: string | null }>(
      AGENT,
      "select body, status, sent_by, wamid from public.messages where conversation_id = $1 order by created_at desc limit 1",
      [conv.id],
    );
    expect(last).toMatchObject({ body: "Yes, 9am works!", status: "sent", sent_by: AGENT, wamid: null });
    await expect(run(OUTSIDER, "select public.demo_reply($1, 'text', 'hi')", [conv.id])).rejects.toThrow(/not found/);
    await expect(run(AGENT, "select public.demo_reply($1, 'text', '   ')", [conv.id])).rejects.toThrow(/Type a message/);
  });

  it("refuses replies to the demo lead who said STOP", async () => {
    const conv = await one<{ id: string }>(
      OWNER,
      "select v.id from public.conversations v join public.contacts c on c.id = v.contact_id where c.opted_out",
    );
    await expect(run(OWNER, "select public.demo_reply($1, 'text', 'hello?')", [conv.id])).rejects.toThrow(/STOP/);
  });

  it("keeps demo and real numbers apart", async () => {
    const real = (
      await server<{ id: string }>(
        "insert into public.whatsapp_accounts (workspace_id, phone_number_id, waba_id) values ($1, '1234567890', '9876543210') returning id",
        [ws],
      )
    )[0];
    const demoContact = await one<{ id: string }>(OWNER, "select id from public.contacts where workspace_id = $1 and is_demo limit 1", [ws]);
    await expect(
      server("insert into public.conversations (workspace_id, contact_id, account_id) values ($1, $2, $3)", [ws, demoContact.id, real.id]),
    ).rejects.toThrow(/Demo contacts stay/);

    const realContact = (
      await server<{ id: string }>("insert into public.contacts (workspace_id, wa_id) values ($1, '61400999888') returning id", [ws])
    )[0];
    const demoAcc = await one<{ id: string }>(OWNER, "select id from public.whatsapp_accounts where workspace_id = $1 and is_demo", [ws]);
    await expect(
      server("insert into public.conversations (workspace_id, contact_id, account_id) values ($1, $2, $3)", [ws, realContact.id, demoAcc.id]),
    ).rejects.toThrow(/Demo contacts stay/);

    const realConv = (
      await server<{ id: string }>(
        "insert into public.conversations (workspace_id, contact_id, account_id) values ($1, $2, $3) returning id",
        [ws, realContact.id, real.id],
      )
    )[0];
    await expect(run(OWNER, "select public.demo_reply($1, 'text', 'x')", [realConv.id])).rejects.toThrow(/Not a demo/);

    await expect(
      server("insert into public.whatsapp_accounts (workspace_id, phone_number_id, waba_id) values ($1, 'demo-x', 'demo')", [ws]),
    ).rejects.toThrow(/check constraint/);
  });

  it("removal deletes only demo rows and lets it load again", async () => {
    await expect(run(AGENT, "select public.remove_demo_data($1)", [ws])).rejects.toThrow(/owner or an admin/);
    const { n } = await one<{ n: number }>(OWNER, "select public.remove_demo_data($1) as n", [ws]);
    expect(n).toBe(10);
    const left = await one<{ demo: number; real: number; accounts: number }>(
      OWNER,
      `select (select count(*)::int from public.contacts where workspace_id = $1 and is_demo) demo,
              (select count(*)::int from public.contacts where workspace_id = $1 and not is_demo) real,
              (select count(*)::int from public.whatsapp_accounts where workspace_id = $1) accounts`,
      [ws],
    );
    expect(left).toEqual({ demo: 0, real: 1, accounts: 1 });
    const again = await one<{ n: number }>(OWNER, "select public.load_demo_data($1) as n", [ws]);
    expect(again.n).toBe(10);
  });

  it("skips a demo number the workspace already uses", async () => {
    const other = (await one<{ id: string }>(OWNER, "select public.create_workspace('Clash') as id")).id;
    await run(OWNER, "insert into public.contacts (workspace_id, wa_id, name) values ($1, '61491570006', 'Real Priya')", [other]);
    const { n } = await one<{ n: number }>(OWNER, "select public.load_demo_data($1) as n", [other]);
    expect(n).toBe(9);
  });

  it("is blocked while the trial or plan has ended", async () => {
    const lapsed = (await one<{ id: string }>(OWNER, "select public.create_workspace('Lapsed') as id")).id;
    await server("update public.workspace_billing set trial_ends_at = now() - interval '1 minute' where workspace_id = $1", [lapsed]);
    await expect(run(OWNER, "select public.load_demo_data($1)", [lapsed])).rejects.toThrow(/ended/);
  });
});

describe("0009 rollback script", () => {
  it("removes demo data and columns cleanly", async () => {
    const { readFileSync } = await import("node:fs");
    const path = await import("node:path");
    const rb = await bootDb();
    await addUser(rb, OWNER, "owner@example.com");
    const w = await as(rb, "authenticated", OWNER, async (q) => (await q<{ id: string }>("select public.create_workspace('RB') as id"))[0].id);
    await as(rb, "authenticated", OWNER, (q) => q("select public.load_demo_data($1)", [w]));
    await rb.exec(readFileSync(path.resolve(__dirname, "../supabase/rollback/0009_demo_data_down.sql"), "utf8"));
    const left = (await rb.query<{ c: number }>("select count(*)::int c from public.contacts")).rows[0];
    expect(left.c).toBe(0);
    await expect(rb.query("select public.load_demo_data($1)", [w])).rejects.toThrow();
    await rb.query("insert into public.whatsapp_accounts (workspace_id, phone_number_id, waba_id) values ($1, '12345', '67890')", [w]);
  });
});
