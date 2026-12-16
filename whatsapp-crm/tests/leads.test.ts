import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { addUser, as, bootDb } from "./db-harness";

const OWNER = "00000000-0000-0000-0000-0000000000a1";
const AGENT = "00000000-0000-0000-0000-0000000000a2";
const OTHER = "00000000-0000-0000-0000-0000000000b1";

let db: PGlite;
let ws: string;
let otherWs: string;
let stages: Record<string, string>;

type Contact = Record<string, unknown> & { id: string };

async function createWorkspace(user: string, name: string) {
  return as(db, "authenticated", user, async (q) => (await q<{ id: string }>("select public.create_workspace($1) as id", [name]))[0].id);
}

function addContact(waId: string, extra: Record<string, unknown> = {}, user = OWNER): Promise<Contact> {
  const cols = ["workspace_id", "wa_id", ...Object.keys(extra)];
  const vals = [ws, waId, ...Object.values(extra)];
  const ph = vals.map((_, i) => `$${i + 1}`).join(",");
  return as(db, "authenticated", user, async (q) => (await q<Contact>(`insert into public.contacts (${cols.join(",")}) values (${ph}) returning *`, vals))[0]);
}

function update(id: string, set: Record<string, unknown>, user = AGENT): Promise<Contact> {
  const keys = Object.keys(set);
  const sql = `update public.contacts set ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")} where id = $1 returning *`;
  return as(db, "authenticated", user, async (q) => (await q<Contact>(sql, [id, ...Object.values(set)]))[0]);
}

function dashboard(user: string, workspace = ws) {
  return as(db, "authenticated", user, async (q) =>
    (await q<{ d: Record<string, unknown> }>(
      "select public.lead_dashboard($1, now() - interval '30 days', now() + interval '1 minute', 'Australia/Sydney') as d",
      [workspace],
    ))[0].d,
  );
}

beforeAll(async () => {
  db = await bootDb();
  await addUser(db, OWNER, "owner@example.com");
  await addUser(db, AGENT, "agent@example.com");
  await addUser(db, OTHER, "other@example.com");
  ws = await createWorkspace(OWNER, "Harbour Plumbing");
  otherWs = await createWorkspace(OTHER, "Someone Else");
  await as(db, "service_role", null, (q) =>
    q("insert into public.workspace_members (workspace_id, user_id, role, display_name) values ($1,$2,'agent','Sam')", [ws, AGENT]),
  );
  const rows = await as(db, "authenticated", OWNER, (q) =>
    q<{ id: string; name: string; outcome: string }>("select id, name, outcome from public.pipeline_stages where workspace_id = $1", [ws]),
  );
  stages = Object.fromEntries(rows.map((r) => [r.name, r.id]));
  expect(rows.find((r) => r.name === "Won")?.outcome).toBe("won");
  expect(rows.find((r) => r.name === "Lost")?.outcome).toBe("lost");
});

describe("lead status follows the pipeline", () => {
  it("marks a lead won when moved to Won, and reopens it when moved back", async () => {
    const c = await addContact("61400000001", { lead_source: "website", deal_value: 500, stage_id: stages["New lead"] });
    expect(c.lead_status).toBe("open");
    expect(c.status_changed_at).toBeNull();
    const won = await update(c.id, { stage_id: stages.Won });
    expect(won.lead_status).toBe("won");
    expect(won.status_changed_at).not.toBeNull();
    const reopened = await update(c.id, { stage_id: stages.Qualified });
    expect(reopened.lead_status).toBe("open");
  });

  it("keeps the lost reason only while the lead is lost", async () => {
    const c = await addContact("61400000002", { stage_id: stages.Contacted });
    const lost = await update(c.id, { stage_id: stages.Lost, lost_reason: "price" });
    expect([lost.lead_status, lost.lost_reason]).toEqual(["lost", "price"]);
    const reopened = await update(c.id, { lead_status: "open" });
    expect(reopened.lost_reason).toBeNull();
  });

  it("records every change with who made it", async () => {
    const c = await addContact("61400000003", { lead_source: "referral", stage_id: stages["New lead"] });
    await update(c.id, { stage_id: stages.Won });
    const events = await as(db, "authenticated", OWNER, (q) =>
      q<{ kind: string; to_value: string; actor: string }>("select kind, to_value, actor from public.lead_events where contact_id = $1 order by id", [c.id]),
    );
    expect(events.map((e) => e.kind)).toEqual(["created", "stage", "status"]);
    expect(events[2]).toMatchObject({ to_value: "won", actor: AGENT });
  });

  it("doesn't let members write history or the system timestamps", async () => {
    const c = await addContact("61400000004");
    await expect(update(c.id, { first_response_at: new Date().toISOString() })).rejects.toThrow(/permission denied/);
    await expect(update(c.id, { consent_at: new Date().toISOString() })).rejects.toThrow(/permission denied/);
    await expect(
      as(db, "authenticated", OWNER, (q) =>
        q("insert into public.lead_events (workspace_id, contact_id, kind) values ($1,$2,'status')", [ws, c.id]),
      ),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("consent (Spam Act 2003)", () => {
  it("needs a note of how consent was given, and stamps when", async () => {
    const c = await addContact("61400000010");
    await expect(update(c.id, { consent_basis: "express" })).rejects.toThrow(/consent_needs_method/);
    const ok = await update(c.id, { consent_basis: "express", consent_method: "Ticked the box on the website form" });
    expect(ok.consent_at).not.toBeNull();
    const kinds = await as(db, "authenticated", OWNER, (q) =>
      q<{ kind: string }>("select kind from public.lead_events where contact_id = $1", [c.id]),
    );
    expect(kinds.map((k) => k.kind)).toContain("consent");
  });

  it("withdraws consent when the contact says STOP, and blocks re-recording it", async () => {
    const c = await addContact("61400000011", { consent_basis: "inferred", consent_method: "Existing customer" });
    expect(c.consent_basis).toBe("inferred");
    const stopped = await as(db, "service_role", null, async (q) =>
      (await q<Contact>("update public.contacts set opted_out = true, opted_out_at = now() where id = $1 returning *", [c.id]))[0],
    );
    expect([stopped.consent_basis, stopped.consent_method, stopped.consent_at]).toEqual(["none", null, null]);
    await expect(update(c.id, { consent_basis: "express", consent_method: "Said yes on the phone" })).rejects.toThrow(/opted out/);
  });
});

describe("response time", () => {
  it("measures the first human reply, ignoring auto-replies", async () => {
    await as(db, "service_role", null, (q) =>
      q("insert into public.whatsapp_accounts (workspace_id, phone_number_id, waba_id) values ($1,'333333','99999')", [ws]),
    );
    const r = await as(db, "service_role", null, async (q) =>
      (await q<{ r: { contact_id: string; conversation_id: string } }>(
        "select public.ingest_inbound('333333','61400000020','Pat','wamid.L1','text','Hi, need a quote',now() - interval '30 minutes',null) as r",
      ))[0].r,
    );
    await as(db, "service_role", null, (q) =>
      q("select public.record_outbound($1,'wamid.L2','text','Thanks! (auto)','sent',null,null)", [r.conversation_id]),
    );
    const read = () =>
      as(db, "authenticated", OWNER, async (q) => (await q<Contact>("select * from public.contacts where id = $1", [r.contact_id]))[0]);
    let c = await read();
    expect(c.lead_source).toBe("whatsapp");
    expect(c.first_inbound_at).not.toBeNull();
    expect(c.first_response_at).toBeNull();
    await as(db, "service_role", null, (q) =>
      q("select public.record_outbound($1,'wamid.L3','text','Hi Pat, how can I help?','sent',null,$2)", [r.conversation_id, AGENT]),
    );
    c = await read();
    expect(c.first_response_at).not.toBeNull();
  });
});

describe("dashboard", () => {
  it("totals leads, wins and value for the period", async () => {
    const d = await dashboard(OWNER);
    expect(Number(d.new_leads)).toBeGreaterThanOrEqual(5);
    expect(Number(d.won)).toBe(1); // only the referral lead is still won
    expect(Number(d.lost)).toBe(0); // the lost lead was reopened
    expect(Number(d.avg_first_response_minutes)).toBeGreaterThan(25);
    const sources = d.by_source as { source: string; leads: number }[];
    expect(sources.map((s) => s.source)).toEqual(expect.arrayContaining(["website", "referral", "whatsapp"]));
    expect((d.stages as unknown[]).length).toBe(5);
  });

  it("shows per-person figures only to owners and admins", async () => {
    expect((await dashboard(OWNER)).team).toBeInstanceOf(Array);
    expect((await dashboard(AGENT)).team).toBeNull();
  });

  it("refuses another workspace's numbers and anonymous callers", async () => {
    await expect(dashboard(OTHER, ws)).rejects.toThrow(/not a member/);
    await expect(dashboard(OWNER, otherWs)).rejects.toThrow(/not a member/);
    await expect(
      as(db, "anon", null, (q) => q("select public.lead_dashboard($1, now() - interval '1 day', now(), 'Australia/Sydney')", [ws])),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("rollback script", () => {
  it("removes 0006 cleanly and leaves the pre-0006 app working", async () => {
    const { readFileSync } = await import("node:fs");
    const path = await import("node:path");
    const rb = await bootDb();
    await addUser(rb, OWNER, "owner@example.com");
    const wsId = await as(rb, "authenticated", OWNER, async (q) => (await q<{ id: string }>("select public.create_workspace('Rollback Co') as id"))[0].id);
    await as(rb, "authenticated", OWNER, (q) =>
      q("insert into public.contacts (workspace_id, wa_id, lead_source, consent_basis, consent_method) values ($1,'61400000099','website','express','web form')", [wsId]),
    );
    await rb.exec(readFileSync(path.resolve(__dirname, "../supabase/rollback/0006_leads_down.sql"), "utf8"));

    const cols = await rb.query<{ column_name: string }>(
      "select column_name from information_schema.columns where table_schema='public' and table_name in ('contacts','pipeline_stages') and column_name in ('lead_source','consent_basis','outcome')",
    );
    expect(cols.rows).toHaveLength(0);
    const tbl = await rb.query("select to_regclass('public.lead_events') as t");
    expect((tbl.rows[0] as { t: unknown }).t).toBeNull();

    // What the old app does still works: new workspace, contact insert/update, inbound message.
    const ws2 = await as(rb, "authenticated", OWNER, async (q) => (await q<{ id: string }>("select public.create_workspace('After') as id"))[0].id);
    const [c] = await as(rb, "authenticated", OWNER, (q) =>
      q<{ id: string }>("insert into public.contacts (workspace_id, wa_id, name) values ($1,'61400000098','Kim') returning id", [ws2]),
    );
    await as(rb, "authenticated", OWNER, (q) => q("update public.contacts set deal_value = 10 where id = $1", [c.id]));
    await as(rb, "service_role", null, (q) =>
      q("insert into public.whatsapp_accounts (workspace_id, phone_number_id, waba_id) values ($1,'444444','99999')", [ws2]),
    );
    const r = await as(rb, "service_role", null, async (q) =>
      (await q<{ r: { ok: boolean } }>("select public.ingest_inbound('444444','61400000097','Lee','wamid.R1','text','hi',now(),null) as r"))[0].r,
    );
    expect(r.ok).toBe(true);
  });
});
