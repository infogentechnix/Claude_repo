import { z } from "zod";

// Normalises Meta's WhatsApp Cloud API webhook payload. Unknown or malformed
// items are skipped one by one instead of failing the whole delivery.

export type InboundMessage = {
  kind: "message";
  phoneNumberId: string;
  waId: string;
  profileName: string | null;
  wamid: string;
  sentAt: Date;
  type: string;
  body: string;
};

export type StatusUpdate = {
  kind: "status";
  phoneNumberId: string;
  wamid: string;
  status: "sent" | "delivered" | "read" | "failed";
  error: string | null;
};

export type WebhookEvent = InboundMessage | StatusUpdate;

const messageSchema = z.looseObject({
  from: z.string().regex(/^[0-9]{6,20}$/),
  id: z.string().min(1).max(200),
  timestamp: z.string().regex(/^[0-9]+$/),
  type: z.string().max(30),
  text: z.object({ body: z.string() }).optional(),
  button: z.object({ text: z.string() }).optional(),
  interactive: z
    .object({
      button_reply: z.object({ title: z.string() }).optional(),
      list_reply: z.object({ title: z.string() }).optional(),
    })
    .optional(),
  image: z.object({ caption: z.string().optional() }).optional(),
  video: z.object({ caption: z.string().optional() }).optional(),
  document: z.object({ caption: z.string().optional(), filename: z.string().optional() }).optional(),
  location: z.object({ latitude: z.number(), longitude: z.number(), name: z.string().optional() }).optional(),
  reaction: z.object({ emoji: z.string().optional() }).optional(),
});

const statusSchema = z.looseObject({
  id: z.string().min(1).max(200),
  status: z.enum(["sent", "delivered", "read", "failed"]),
  errors: z.array(z.looseObject({ code: z.number().optional(), title: z.string().optional() })).optional(),
});

const valueSchema = z.looseObject({
  metadata: z.object({ phone_number_id: z.string() }),
  contacts: z.array(z.looseObject({ wa_id: z.string(), profile: z.object({ name: z.string() }).optional() })).optional(),
  messages: z.array(z.unknown()).optional(),
  statuses: z.array(z.unknown()).optional(),
});

const payloadSchema = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z.array(
    z.looseObject({
      changes: z.array(z.looseObject({ field: z.string(), value: z.unknown() })),
    }),
  ),
});

const MAX_BODY = 4096;

export function messageText(m: z.infer<typeof messageSchema>): string {
  const text =
    m.text?.body ??
    m.button?.text ??
    m.interactive?.button_reply?.title ??
    m.interactive?.list_reply?.title ??
    m.image?.caption ??
    m.video?.caption ??
    m.document?.caption ??
    (m.location ? `[location] ${m.location.name ?? ""} ${m.location.latitude},${m.location.longitude}`.trim() : undefined) ??
    (m.reaction ? `[reaction] ${m.reaction.emoji ?? ""}`.trim() : undefined);
  const fallback = m.type === "document" && m.document?.filename ? `[document] ${m.document.filename}` : `[${m.type}]`;
  return (text && text.length > 0 ? text : fallback).slice(0, MAX_BODY);
}

export function parseWebhook(payload: unknown): WebhookEvent[] {
  const parsed = payloadSchema.safeParse(payload);
  if (!parsed.success) return [];
  const events: WebhookEvent[] = [];

  for (const entry of parsed.data.entry) {
    for (const change of entry.changes) {
      if (change.field !== "messages") continue;
      const value = valueSchema.safeParse(change.value);
      if (!value.success) continue;
      const phoneNumberId = value.data.metadata.phone_number_id;
      const names = new Map((value.data.contacts ?? []).map((c) => [c.wa_id, c.profile?.name ?? null]));

      for (const raw of value.data.messages ?? []) {
        const m = messageSchema.safeParse(raw);
        if (!m.success) continue;
        events.push({
          kind: "message",
          phoneNumberId,
          waId: m.data.from,
          profileName: names.get(m.data.from) ?? null,
          wamid: m.data.id,
          sentAt: new Date(Number(m.data.timestamp) * 1000),
          type: m.data.type,
          body: messageText(m.data),
        });
      }
      for (const raw of value.data.statuses ?? []) {
        const s = statusSchema.safeParse(raw);
        if (!s.success) continue;
        const err = s.data.errors?.[0];
        events.push({
          kind: "status",
          phoneNumberId,
          wamid: s.data.id,
          status: s.data.status,
          error: err ? `${err.code ?? ""} ${err.title ?? ""}`.trim() : null,
        });
      }
    }
  }
  return events;
}
