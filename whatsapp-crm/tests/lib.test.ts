import { createHmac, randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { decryptSecret, encryptSecret, loadKey } from "@/lib/crypto";
import { safeEqual, verifyMetaSignature } from "@/lib/whatsapp/signature";
import { parseWebhook } from "@/lib/whatsapp/parse";
import { buildMessagePayload, sendMessage, WhatsAppApiError } from "@/lib/whatsapp/client";
import { matchAutoReply, optKeyword, parseTags, serviceWindow, toWaId } from "@/lib/rules";
import { LEAD_SOURCES, canMarket, label, resolvePeriod } from "@/lib/leads";

const key = randomBytes(32);

describe("secret encryption", () => {
  it("round-trips a token", () => {
    const enc = encryptSecret("EAAG-token", "acc-1", key);
    expect(enc).not.toContain("EAAG");
    expect(decryptSecret(enc, "acc-1", key)).toBe("EAAG-token");
  });
  it("uses a fresh IV every time", () => {
    expect(encryptSecret("x", "a", key)).not.toBe(encryptSecret("x", "a", key));
  });
  it("refuses a ciphertext moved to another account", () => {
    const enc = encryptSecret("EAAG-token", "acc-1", key);
    expect(() => decryptSecret(enc, "acc-2", key)).toThrow();
  });
  it("refuses tampered ciphertext", () => {
    const parts = encryptSecret("EAAG-token", "a", key).split(":");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decryptSecret(parts.join(":"), "a", key)).toThrow();
  });
  it("rejects weak keys", () => {
    expect(() => loadKey("short")).toThrow(/64 hex/);
    expect(() => loadKey(undefined)).toThrow();
  });
});

describe("Meta webhook signature", () => {
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
  const sign = (b: string, s: string) => "sha256=" + createHmac("sha256", s).update(b).digest("hex");
  it("accepts a correct signature", () => {
    expect(verifyMetaSignature(body, sign(body, "app-secret"), "app-secret")).toBe(true);
  });
  it("rejects wrong secret, altered body, missing or malformed header", () => {
    expect(verifyMetaSignature(body, sign(body, "other"), "app-secret")).toBe(false);
    expect(verifyMetaSignature(body + " ", sign(body, "app-secret"), "app-secret")).toBe(false);
    expect(verifyMetaSignature(body, null, "app-secret")).toBe(false);
    expect(verifyMetaSignature(body, "sha256=zz", "app-secret")).toBe(false);
    expect(verifyMetaSignature(body, sign(body, ""), "")).toBe(false);
  });
  it("compares verify tokens safely", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
});

const payload = {
  object: "whatsapp_business_account",
  entry: [
    {
      id: "WABA",
      changes: [
        {
          field: "messages",
          value: {
            messaging_product: "whatsapp",
            metadata: { display_phone_number: "15550000000", phone_number_id: "123456" },
            contacts: [{ wa_id: "923001234567", profile: { name: "Ayesha" } }],
            messages: [
              { from: "923001234567", id: "wamid.1", timestamp: "1765000000", type: "text", text: { body: "Price?" } },
              { from: "923001234567", id: "wamid.2", timestamp: "1765000001", type: "image", image: { id: "m1" } },
              { from: "923001234567", id: "wamid.3", timestamp: "1765000002", type: "interactive", interactive: { type: "button_reply", button_reply: { id: "b", title: "Yes" } } },
              { from: "not-a-number", id: "wamid.bad", timestamp: "1", type: "text", text: { body: "x" } },
            ],
            statuses: [{ id: "wamid.out", status: "failed", timestamp: "1", recipient_id: "1", errors: [{ code: 131047, title: "Re-engagement message" }] }],
          },
        },
      ],
    },
  ],
};

describe("webhook parsing", () => {
  it("normalises messages and statuses and skips malformed items", () => {
    const events = parseWebhook(payload);
    expect(events).toHaveLength(4);
    expect(events[0]).toMatchObject({ kind: "message", phoneNumberId: "123456", waId: "923001234567", profileName: "Ayesha", body: "Price?" });
    expect(events[0].kind === "message" && events[0].sentAt.toISOString()).toBe("2025-12-06T05:46:40.000Z");
    expect(events[1]).toMatchObject({ body: "[image]" });
    expect(events[2]).toMatchObject({ body: "Yes" });
    expect(events[3]).toMatchObject({ kind: "status", status: "failed", error: "131047 Re-engagement message" });
  });
  it("returns nothing for junk", () => {
    expect(parseWebhook(null)).toEqual([]);
    expect(parseWebhook({ object: "page", entry: [] })).toEqual([]);
    expect(parseWebhook({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: {} }] }] })).toEqual([]);
  });
});

describe("rules", () => {
  it("tracks the 24-hour service window", () => {
    const now = new Date("2026-01-02T12:00:00Z");
    expect(serviceWindow("2026-01-02T00:00:00Z", now)).toMatchObject({ open: true, msLeft: 12 * 3600_000 });
    expect(serviceWindow("2026-01-01T11:59:59Z", now).open).toBe(false);
    expect(serviceWindow(null, now).open).toBe(false);
  });
  it("detects STOP and START only as whole messages", () => {
    expect(optKeyword(" STOP! ")).toBe("out");
    expect(optKeyword("Unsubscribe")).toBe("out");
    expect(optKeyword("start")).toBe("in");
    expect(optKeyword("please don't stop sending")).toBeNull();
  });
  it("matches auto-replies by exact keyword or whole word", () => {
    const rules = [
      { keyword: "price", match_type: "contains" as const, reply: "Our prices…", active: true },
      { keyword: "hours", match_type: "exact" as const, reply: "9–5", active: true },
      { keyword: "off", match_type: "contains" as const, reply: "x", active: false },
    ];
    expect(matchAutoReply("What is the PRICE?", rules)?.reply).toBe("Our prices…");
    expect(matchAutoReply("pricey", rules)).toBeNull();
    expect(matchAutoReply("Hours", rules)?.reply).toBe("9–5");
    expect(matchAutoReply("your hours?", rules)).toBeNull();
    expect(matchAutoReply("day off", rules)).toBeNull();
  });
  it("cleans tags and phone numbers", () => {
    expect(parseTags("VIP, lead , vip,,")).toEqual(["vip", "lead"]);
    expect(toWaId("+92 300-123 4567")).toBe("923001234567");
    expect(toWaId("0092 300 1234567")).toBe("923001234567");
    expect(toWaId("abc")).toBeNull();
  });
});

describe("WhatsApp client", () => {
  it("builds text and template payloads", () => {
    expect(buildMessagePayload({ kind: "text", to: "1", body: "hi" })).toMatchObject({ type: "text", text: { body: "hi", preview_url: false } });
    expect(buildMessagePayload({ kind: "template", to: "1", name: "hello_world", language: "en_US", bodyParams: ["Ali"] })).toMatchObject({
      type: "template",
      template: { name: "hello_world", language: { code: "en_US" }, components: [{ type: "body", parameters: [{ type: "text", text: "Ali" }] }] },
    });
  });
  it("returns the message id and sends the token only in the header", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ messages: [{ id: "wamid.ok" }] }), { status: 200 }));
    const r = await sendMessage({ phoneNumberId: "123456", token: "SECRET", fetchImpl }, { kind: "text", to: "1", body: "hi" });
    expect(r.wamid).toBe("wamid.ok");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://graph.facebook.com/v23.0/123456/messages");
    expect(String(init.body)).not.toContain("SECRET");
  });
  it("raises a clean error without leaking the token", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: { message: "Invalid OAuth access token", code: 190 } }), { status: 401 }));
    const err = await sendMessage({ phoneNumberId: "123456", token: "SECRET", fetchImpl }, { kind: "text", to: "1", body: "x" }).catch((e) => e);
    expect(err).toBeInstanceOf(WhatsAppApiError);
    expect(err.code).toBe(190);
    expect(String(err.message)).not.toContain("SECRET");
  });
  it("refuses a malformed phone number id before calling Meta", async () => {
    const fetchImpl = vi.fn();
    await expect(sendMessage({ phoneNumberId: "../me", token: "t", fetchImpl }, { kind: "text", to: "1", body: "x" })).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("lead helpers", () => {
  it("allows marketing only with consent and no STOP", () => {
    expect(canMarket({ opted_out: false, consent_basis: "express" })).toBe(true);
    expect(canMarket({ opted_out: false, consent_basis: "inferred" })).toBe(true);
    expect(canMarket({ opted_out: false, consent_basis: "none" })).toBe(false);
    expect(canMarket({ opted_out: true, consent_basis: "express" })).toBe(false);
  });

  it("labels known keys and refuses prototype keys", () => {
    expect(label(LEAD_SOURCES, "qr_code")).toBe("QR code");
    expect(label(LEAD_SOURCES, "constructor", "?")).toBe("?");
    expect(label(LEAD_SOURCES, null)).toBe("—");
  });

  it("starts periods at local midnight in the chosen Australian zone", () => {
    const now = new Date("2026-12-16T03:00:00Z"); // 2:00 pm, 16 Dec in Sydney (AEDT, +11)
    const week = resolvePeriod("7d", "Australia/Sydney", now);
    expect(week.from.toISOString()).toBe("2026-12-09T13:00:00.000Z"); // midnight 10 Dec Sydney
    expect(week.to).toBe(now);
    const month = resolvePeriod("month", "Australia/Perth", now); // +8, no daylight saving
    expect(month.from.toISOString()).toBe("2026-11-30T16:00:00.000Z"); // midnight 1 Dec Perth
  });

  it("falls back to safe defaults for anything else in the URL", () => {
    const r = resolvePeriod("'; drop table contacts; --", "Europe/London", new Date("2026-12-16T03:00:00Z"));
    expect([r.period, r.tz]).toEqual(["30d", "Australia/Sydney"]);
    expect(resolvePeriod(["7d"], undefined).period).toBe("30d");
  });
});
