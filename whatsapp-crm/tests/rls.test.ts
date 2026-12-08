import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { addUser, as, bootDb } from "./db-harness";

const ALICE = "00000000-0000-0000-0000-00000000000a";
const BOB = "00000000-0000-0000-0000-00000000000b";
const AGENT = "00000000-0000-0000-0000-0000000000c1";

let db: PGlite;
let wsA: string;
let wsB: string;

async function createWorkspace(user: string, name: string): Promise<string> {
  return as(db, "authenticated", user, async (q) => {
    const [row] = await q<{ id: string }>("select public.create_workspace($1) as id", [name]);
    return row.id;
  });
}

async function connectNumber(ws: string, phoneNumberId: string) {
  return as(db, "service_role", null, async (q) => {
    const [acc] = await q<{ id: string }>(
      "insert into public.whatsapp_accounts (workspace_id, phone_number_id, waba_id) values ($1,$2,'99999') returning id",
      [ws, phoneNumberId],
    );
    await q("insert into public.whatsapp_account_secrets (account_id, access_token_enc) values ($1, 'v1:secret')", [acc.id]);
    return acc.id;
  });
}

function ingest(phoneNumberId: string, waId: string, wamid: string, body: string, opt: string | null = null) {
  return as(db, "service_role", null, async (q) => {
    const [r] = await q<{ r: Record<string, unknown> }>(
      "select public.ingest_inbound($1,$2,'Customer',$3,'text',$4,now(),$5) as r",
      [phoneNumberId, waId, wamid, body, opt],
    );
    return r.r;
  });
}

beforeAll(async () => {
  db = await bootDb();
  await addUser(db, ALICE, "alice@example.com");
  await addUser(db, BOB, "bob@example.com");
  await addUser(db, AGENT, "agent@example.com");
  wsA = await createWorkspace(ALICE, "Alice Co");
  wsB = await createWorkspace(BOB, "Bob Co");
  await as(db, "service_role", null, (q) =>
    q("insert into public.workspace_members (workspace_id, user_id, role) values ($1,$2,'agent')", [wsA, AGENT]),
  );
  await connectNumber(wsA, "111111");
  await connectNumber(wsB, "222222");
  await ingest("111111", "15550001111", "wamid.A1", "Hi from A's customer");
  await ingest("222222", "15550002222", "wamid.B1", "Hi from B's customer");
});

describe("workspace isolation", () => {
  it("creates the workspace with the creator as owner and default stages", async () => {
    const rows = await as(db, "authenticated", ALICE, (q) =>
      q<{ role: string }>("select role from public.workspace_members where workspace_id = $1", [wsA]),
    );
    expect(rows.map((r) => r.role).sort()).toEqual(["agent", "owner"]);
    const stages = await as(db, "authenticated", ALICE, (q) =>
      q("select * from public.pipeline_stages where workspace_id = $1", [wsA]),
    );
    expect(stages).toHaveLength(5);
  });

  it("never shows one workspace's contacts, conversations or messages to another", async () => {
    for (const table of ["workspaces", "contacts", "conversations", "messages", "whatsapp_accounts", "pipeline_stages"]) {
      const rows = await as(db, "authenticated", BOB, (q) =>
        q<{ workspace_id?: string; id: string }>(`select * from public.${table}`),
      );
      const leaked = rows.filter((r) => (r.workspace_id ?? r.id) === wsA);
      expect(leaked, table).toHaveLength(0);
      expect(rows.length, table).toBeGreaterThan(0);
    }
  });

  it("shows nothing at all to anonymous visitors", async () => {
    await expect(as(db, "anon", null, (q) => q("select * from public.contacts"))).rejects.toThrow(/permission denied/);
  });

  it("refuses to insert a contact into someone else's workspace", async () => {
    await expect(
      as(db, "authenticated", BOB, (q) =>
        q("insert into public.contacts (workspace_id, wa_id) values ($1, '15559990000')", [wsA]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("refuses to point a contact at another workspace's pipeline stage", async () => {
    const [stageA] = await as(db, "authenticated", ALICE, (q) =>
      q<{ id: string }>("select id from public.pipeline_stages where workspace_id = $1 limit 1", [wsA]),
    );
    await expect(
      as(db, "authenticated", BOB, (q) =>
        q("insert into public.contacts (workspace_id, wa_id, stage_id) values ($1, '15559990001', $2)", [wsB, stageA.id]),
      ),
    ).rejects.toThrow(/foreign key/);
  });
});

describe("secrets and server-only writes", () => {
  it("never lets a signed-in user read WhatsApp tokens, even their own", async () => {
    for (const [role, user] of [["authenticated", ALICE], ["anon", null]] as const) {
      await expect(as(db, role, user, (q) => q("select * from public.whatsapp_account_secrets"))).rejects.toThrow(
        /permission denied/,
      );
    }
  });

  it("does not let users forge messages or grant themselves roles", async () => {
    const [conv] = await as(db, "authenticated", ALICE, (q) =>
      q<{ id: string }>("select id from public.conversations where workspace_id = $1", [wsA]),
    );
    await expect(
      as(db, "authenticated", ALICE, (q) =>
        q("insert into public.messages (workspace_id, conversation_id, direction, status, body) values ($1,$2,'out','sent','fake')", [wsA, conv.id]),
      ),
    ).rejects.toThrow(/row-level security|permission denied/);
    await expect(
      as(db, "authenticated", AGENT, (q) =>
        q("update public.workspace_members set role = 'owner' where user_id = $1", [AGENT]),
      ),
    ).resolves.toBeDefined();
    const [me] = await as(db, "authenticated", AGENT, (q) =>
      q<{ role: string }>("select role from public.workspace_members where user_id = $1", [AGENT]),
    );
    expect(me.role).toBe("agent");
  });

  it("does not let users call the server-only ingest function", async () => {
    await expect(
      as(db, "authenticated", ALICE, (q) =>
        q("select public.ingest_inbound('111111','15550001111','x','wamid.X','text','x',now(),null)"),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it("does not let a member undo a customer's STOP", async () => {
    await ingest("111111", "15550003333", "wamid.A-stop", "STOP", "out");
    await expect(
      as(db, "authenticated", ALICE, (q) =>
        q("update public.contacts set opted_out = false where wa_id = '15550003333'"),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it("lets an agent edit contacts but only an admin delete them", async () => {
    await as(db, "authenticated", AGENT, (q) =>
      q("update public.contacts set tags = '{vip}' where wa_id = '15550001111'"),
    );
    const deleted = await as(db, "authenticated", AGENT, (q) =>
      q("delete from public.contacts where wa_id = '15550001111' returning id"),
    );
    expect(deleted).toHaveLength(0);
  });

  it("hides the audit log from agents", async () => {
    const forAgent = await as(db, "authenticated", AGENT, (q) => q("select * from public.audit_log"));
    const forOwner = await as(db, "authenticated", ALICE, (q) => q("select * from public.audit_log"));
    expect(forAgent).toHaveLength(0);
    expect(forOwner.length).toBeGreaterThan(0);
  });
});

describe("webhook ingestion", () => {
  it("is idempotent when Meta retries the same message", async () => {
    const first = await ingest("111111", "15550004444", "wamid.dup", "hello");
    const again = await ingest("111111", "15550004444", "wamid.dup", "hello");
    expect(first.inserted).toBe(true);
    expect(again.inserted).toBe(false);
    const msgs = await as(db, "service_role", null, (q) => q("select * from public.messages where wamid = 'wamid.dup'"));
    expect(msgs).toHaveLength(1);
    const [conv] = await as(db, "service_role", null, (q) =>
      q<{ unread_count: number }>("select unread_count from public.conversations where id = $1", [first.conversation_id]),
    );
    expect(conv.unread_count).toBe(1);
  });

  it("ignores messages for numbers nobody connected", async () => {
    const r = await ingest("000000", "15550005555", "wamid.none", "hi");
    expect(r).toMatchObject({ ok: false, reason: "unknown_number" });
  });

  it("never moves a delivery status backwards", async () => {
    const conv = (await ingest("111111", "15550006666", "wamid.in6", "hi")).conversation_id as string;
    await as(db, "service_role", null, (q) =>
      q("select public.record_outbound($1,'wamid.out6','text','reply','sent',null,null)", [conv]),
    );
    const status = async (s: string) =>
      as(db, "service_role", null, (q) => q("select public.apply_status('wamid.out6',$1,null)", [s]));
    await status("read");
    await status("delivered");
    const [m] = await as(db, "service_role", null, (q) =>
      q<{ status: string }>("select status from public.messages where wamid = 'wamid.out6'"),
    );
    expect(m.status).toBe("read");
  });
});

describe("API surface", () => {
  it("keeps RLS helper functions out of the public API schema", async () => {
    const rows = await as(db, "service_role", null, (q) =>
      q<{ nspname: string }>(
        "select n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.proname in ('is_member','has_role')",
      ),
    );
    expect(rows.map((r) => r.nspname)).toEqual(["private", "private"]);
  });
});
