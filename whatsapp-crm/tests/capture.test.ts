import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { addUser, as, bootDb } from "./db-harness";

const OWNER = "00000000-0000-0000-0000-0000000000c1";
const AGENT = "00000000-0000-0000-0000-0000000000c2";
const OTHER = "00000000-0000-0000-0000-0000000000d1";

let db: PGlite;
let ws: string;
let otherWs: string;

type Row = Record<string, unknown>;

async function createWorkspace(user: string, name: string) {
  return as(db, "authenticated", user, async (q) => (await q<{ id: string }>("select public.create_workspace($1) as id", [name]))[0].id);
}

function addLink(code: string, extra: Row = {}, user = OWNER, workspace = ws) {
  const base: Row = { workspace_id: workspace, code, name: "Shop counter", source: "qr_code", wa_number: "61400000000", ...extra };
  const cols = Object.keys(base);
  const ph = cols.map((_, i) => `$${i + 1}`).join(",");
  return as(db, "authenticated", user, async (q) => (await q<Row>(`insert into public.lead_links (${cols.join(",")}) values (${ph}) returning *`, Object.values(base)))[0]);
}

function server<T = Row>(sql: string, params: unknown[] = []) {
  return as(db, "service_role", null, async (q) => (await q<{ r: T }>(sql, params))[0].r);
}

function contactByWaId(waId: string, workspace = ws) {
  return as(db, "service_role", null, async (q) => (await q<Row>("select * from public.contacts where workspace_id = $1 and wa_id = $2", [workspace, waId]))[0]);
}

function inbound(waId: string, wamid: string, body: string, at = "now()") {
  return server<{ ok: boolean }>(`select public.ingest_inbound('777777', $1, 'Visitor', $2, 'text', $3, ${at}, null) as r`, [waId, wamid, body]);
}

beforeAll(async () => {
  db = await bootDb();
  await addUser(db, OWNER, "owner@example.com");
  await addUser(db, AGENT, "agent@example.com");
  await addUser(db, OTHER, "other@example.com");
  ws = await createWorkspace(OWNER, "Harbour Plumbing");
  otherWs = await createWorkspace(OTHER, "Someone Else");
  await as(db, "service_role", null, async (q) => {
    await q("insert into public.workspace_members (workspace_id, user_id, role, display_name) values ($1,$2,'agent','Sam')", [ws, AGENT]);
    await q("insert into public.whatsapp_accounts (workspace_id, phone_number_id, waba_id, display_phone) values ($1,'777777','888888','+61 400 000 000')", [ws]);
  });
});

describe("lead links: who can do what", () => {
  it("lets owners create links, with counters and owner set by the server", async () => {
    const link = await addLink("K7P2QX");
    expect(link).toMatchObject({ clicks: 0, form_submissions: 0, created_by: OWNER, active: true });
  });

  it("refuses agents, other workspaces and bad codes", async () => {
    await expect(addLink("AAAAAA", {}, AGENT)).rejects.toThrow(/row-level security/);
    await expect(addLink("BBBBBB", {}, OTHER)).rejects.toThrow(/row-level security/);
    await expect(addLink("OOOO11")).rejects.toThrow(/check constraint/); // O, 1 are not allowed
  });

  it("lets agents see links but not members of other workspaces", async () => {
    const seen = (user: string) =>
      as(db, "authenticated", user, async (q) => (await q("select code from public.lead_links where workspace_id = $1", [ws])).length);
    expect(await seen(AGENT)).toBeGreaterThan(0);
    expect(await seen(OTHER)).toBe(0);
  });

  it("does not let members change the counters", async () => {
    await expect(
      as(db, "authenticated", OWNER, (q) => q("update public.lead_links set clicks = 999 where code = 'K7P2QX'")),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("opening a link", () => {
  it("counts the click and returns the WhatsApp number and message", async () => {
    await as(db, "authenticated", OWNER, (q) => q("update public.lead_links set prefill = 'Hi, I saw your sign' where code = 'K7P2QX'"));
    const r = await server<Row>("select public.lead_link_open('K7P2QX') as r");
    expect(r).toMatchObject({ ok: true, wa_number: "61400000000", prefill: "Hi, I saw your sign", code: "K7P2QX" });
    const clicks = await as(db, "service_role", null, async (q) => (await q<{ clicks: number }>("select clicks from public.lead_links where code = 'K7P2QX'"))[0].clicks);
    expect(clicks).toBe(1);
  });

  it("refuses unknown, malformed and paused links", async () => {
    await addLink("PAUS3D", { active: false });
    expect(await server("select public.lead_link_open('ZZZZZZ') as r")).toEqual({ ok: false });
    expect(await server("select public.lead_link_open('x'' or 1=1') as r")).toEqual({ ok: false });
    expect(await server("select public.lead_link_open('PAUS3D') as r")).toEqual({ ok: false });
  });

  it("is server-only", async () => {
    for (const role of ["anon", "authenticated"] as const) {
      await expect(as(db, role, role === "anon" ? null : OWNER, (q) => q("select public.lead_link_open('K7P2QX')"))).rejects.toThrow(
        /permission denied/,
      );
    }
  });
});

describe("crediting a new chat to its link", () => {
  it("sets the source from the first message's ref code", async () => {
    await inbound("61411111111", "wamid.A1", "Hi, I saw your sign [ref K7P2QX]");
    const c = await contactByWaId("61411111111");
    expect(c).toMatchObject({ lead_source: "qr_code", lead_source_detail: "Shop counter" });
    expect(c.lead_link_id).toBeTruthy();
  });

  it("uses the link's campaign detail when it has one", async () => {
    await addLink("SUMM3R", { name: "FB summer", source: "facebook_ad", source_detail: "Summer promo" });
    await inbound("61422222222", "wamid.B1", "Hello [ref SUMM3R]");
    expect(await contactByWaId("61422222222")).toMatchObject({ lead_source: "facebook_ad", lead_source_detail: "Summer promo" });
  });

  it("keeps a returning contact's original source", async () => {
    await inbound("61433333333", "wamid.C1", "Hi there", "now() - interval '2 days'");
    await inbound("61433333333", "wamid.C2", "Back again [ref SUMM3R]");
    const c = await contactByWaId("61433333333");
    expect(c.lead_link_id).toBeNull();
    expect(c.lead_source).toBe("whatsapp");
  });

  it("ignores codes from another workspace and paused links", async () => {
    await addLink("QTH3RS", {}, OTHER, otherWs);
    await inbound("61444444444", "wamid.D1", "Hi [ref QTH3RS]");
    await inbound("61455555555", "wamid.E1", "Hi [ref PAUS3D]");
    expect((await contactByWaId("61444444444")).lead_link_id).toBeNull();
    expect((await contactByWaId("61455555555")).lead_link_id).toBeNull();
  });
});

describe("the hosted lead form", () => {
  const submit = (code: string, waId: string, consent: boolean, message = "Leaking tap in the kitchen") =>
    server<Row>("select public.submit_lead_form($1, 'Jo Citizen', $2, $3, $4) as r", [code, waId, message, consent]);

  it("is only open when the link has the form switched on", async () => {
    expect(await submit("K7P2QX", "61466666666", true)).toEqual({ ok: false, reason: "not_found" });
    expect(await server("select public.lead_form_info('K7P2QX') as r")).toBeNull();
    await as(db, "authenticated", OWNER, (q) =>
      q("update public.lead_links set form_enabled = true, privacy_url = 'https://example.com/privacy' where code = 'K7P2QX'"),
    );
    expect(await server("select public.lead_form_info('K7P2QX') as r")).toMatchObject({
      business: "Harbour Plumbing",
      privacy_url: "https://example.com/privacy",
    });
  });

  it("creates the contact with the link's source, the note, and consent only when ticked", async () => {
    expect(await submit("K7P2QX", "61466666666", true)).toMatchObject({ ok: true, new_contact: true, wa_number: "61400000000" });
    const yes = await contactByWaId("61466666666");
    expect(yes).toMatchObject({ name: "Jo Citizen", lead_source: "qr_code", consent_basis: "express" });
    expect(yes.consent_method).toMatch(/web form "Shop counter"/);
    expect(yes.consent_at).toBeTruthy();
    expect(yes.notes).toMatch(/Web form .*: Leaking tap/);

    await submit("K7P2QX", "61477777777", false);
    expect(await contactByWaId("61477777777")).toMatchObject({ consent_basis: "none", consent_method: null });
  });

  it("never records consent for someone who replied STOP", async () => {
    await server("select public.ingest_inbound('777777','61488888888','Max','wamid.F1','text','STOP',now(),'out') as r");
    expect(await submit("K7P2QX", "61488888888", true)).toMatchObject({ ok: true, new_contact: false });
    expect(await contactByWaId("61488888888")).toMatchObject({ opted_out: true, consent_basis: "none" });
  });

  it("rejects bad numbers and counts submissions", async () => {
    expect(await submit("K7P2QX", "0400", true)).toEqual({ ok: false, reason: "bad_phone" });
    const n = await as(db, "service_role", null, async (q) => (await q<{ n: number }>("select form_submissions as n from public.lead_links where code = 'K7P2QX'"))[0].n);
    expect(n).toBe(3);
  });

  it("is server-only", async () => {
    await expect(as(db, "anon", null, (q) => q("select public.submit_lead_form('K7P2QX','x','61499999999','',true)"))).rejects.toThrow(
      /permission denied/,
    );
  });
});

describe("rollback script", () => {
  it("removes 0007 cleanly and keeps contacts and their sources", async () => {
    const { readFileSync } = await import("node:fs");
    const path = await import("node:path");
    const rb = await bootDb();
    await addUser(rb, OWNER, "owner@example.com");
    const wsId = await as(rb, "authenticated", OWNER, async (q) => (await q<{ id: string }>("select public.create_workspace('Rollback Co') as id"))[0].id);
    await as(rb, "service_role", null, async (q) => {
      await q("insert into public.whatsapp_accounts (workspace_id, phone_number_id, waba_id) values ($1,'555555','66666')", [wsId]);
      await q("insert into public.lead_links (workspace_id, code, name, source, wa_number) values ($1,'RBRBRB','Flyer','event','61400000000')", [wsId]);
      await q("select public.ingest_inbound('555555','61400000077','Ana','wamid.R1','text','Hi [ref RBRBRB]',now(),null)");
    });
    await rb.exec(readFileSync(path.resolve(__dirname, "../supabase/rollback/0007_lead_capture_down.sql"), "utf8"));

    expect(((await rb.query("select to_regclass('public.lead_links') as t")).rows[0] as { t: unknown }).t).toBeNull();
    const kept = await rb.query<{ lead_source: string }>("select lead_source from public.contacts where wa_id = '61400000077'");
    expect(kept.rows[0].lead_source).toBe("event");
    // Inbound messages still work without the attribution trigger.
    await as(rb, "service_role", null, (q) => q("select public.ingest_inbound('555555','61400000077','Ana','wamid.R2','text','Again',now(),null)"));
  });
});
