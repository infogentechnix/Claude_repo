import { describe, expect, it, vi } from "vitest";
import { OPT_OUT_REPLY, processEvents, type IngestStore } from "@/lib/ingest";
import type { InboundMessage } from "@/lib/whatsapp/parse";

const msg = (body: string, wamid = "w1", type = "text"): InboundMessage => ({
  kind: "message", phoneNumberId: "123456", waId: "923001234567", profileName: "A", wamid, sentAt: new Date(), type, body,
});

function fakeStore(over: Partial<{ inserted: boolean; opted_out: boolean }> = {}) {
  const store: IngestStore = {
    ingestInbound: vi.fn(async () => ({
      ok: true, inserted: over.inserted ?? true, workspace_id: "ws", account_id: "acc", conversation_id: "conv", opted_out: over.opted_out ?? false,
    })),
    applyStatus: vi.fn(async () => {}),
    autoReplies: vi.fn(async () => [{ keyword: "price", match_type: "contains" as const, reply: "Rs 999", active: true }]),
  };
  return store;
}

describe("processEvents", () => {
  it("sends a matching auto-reply once", async () => {
    const reply = vi.fn(async () => {});
    const s = await processEvents([msg("what's the price?")], fakeStore(), reply);
    expect(reply).toHaveBeenCalledWith({ accountId: "acc", conversationId: "conv", to: "923001234567", body: "Rs 999" });
    expect(s).toMatchObject({ messages: 1, replies: 1 });
  });

  it("does not reply again when Meta retries a message", async () => {
    const reply = vi.fn(async () => {});
    const s = await processEvents([msg("price")], fakeStore({ inserted: false }), reply);
    expect(reply).not.toHaveBeenCalled();
    expect(s.duplicates).toBe(1);
  });

  it("records STOP and confirms the unsubscribe instead of auto-replying", async () => {
    const reply = vi.fn(async () => {});
    const store = fakeStore({ opted_out: true });
    await processEvents([msg("STOP")], store, reply);
    expect(store.ingestInbound).toHaveBeenCalledWith(expect.anything(), "out");
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ body: OPT_OUT_REPLY }));
  });

  it("never auto-replies to an opted-out contact", async () => {
    const reply = vi.fn(async () => {});
    await processEvents([msg("price please")], fakeStore({ opted_out: true }), reply);
    expect(reply).not.toHaveBeenCalled();
  });

  it("keeps going when one event fails", async () => {
    const store = fakeStore();
    (store.ingestInbound as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("db down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const s = await processEvents([msg("hi", "a"), msg("price", "b")], store, vi.fn(async () => {}));
    expect(s).toMatchObject({ errors: 1, messages: 1, replies: 1 });
    spy.mockRestore();
  });

  it("applies delivery statuses", async () => {
    const store = fakeStore();
    await processEvents([{ kind: "status", phoneNumberId: "1", wamid: "w", status: "read", error: null }], store, vi.fn());
    expect(store.applyStatus).toHaveBeenCalledWith("w", "read", null);
  });
});
