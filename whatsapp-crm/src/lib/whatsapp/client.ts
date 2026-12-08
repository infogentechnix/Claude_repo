// Minimal WhatsApp Cloud API client. Errors never include the access token.

export class WhatsAppApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: number,
  ) {
    super(message);
    this.name = "WhatsAppApiError";
  }
}

type Fetch = typeof fetch;

export type SendText = { kind: "text"; to: string; body: string };
export type SendTemplate = { kind: "template"; to: string; name: string; language: string; bodyParams?: string[] };

export type ClientOptions = {
  phoneNumberId: string;
  token: string;
  graphVersion?: string;
  fetchImpl?: Fetch;
  timeoutMs?: number;
};

function graphBase(version = process.env.WHATSAPP_GRAPH_VERSION || "v23.0") {
  if (!/^v[0-9]{1,2}\.[0-9]$/.test(version)) throw new Error("WHATSAPP_GRAPH_VERSION must look like v23.0");
  return `https://graph.facebook.com/${version}`;
}

async function call(opts: ClientOptions, path: string, init: RequestInit): Promise<Record<string, unknown>> {
  const f = opts.fetchImpl ?? fetch;
  const res = await f(`${graphBase(opts.graphVersion)}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${opts.token}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = (data.error ?? {}) as { message?: string; code?: number };
    throw new WhatsAppApiError(err.message?.slice(0, 300) ?? `WhatsApp API error ${res.status}`, res.status, err.code);
  }
  return data;
}

export function buildMessagePayload(msg: SendText | SendTemplate) {
  const base = { messaging_product: "whatsapp", recipient_type: "individual", to: msg.to };
  if (msg.kind === "text") return { ...base, type: "text", text: { body: msg.body, preview_url: false } };
  return {
    ...base,
    type: "template",
    template: {
      name: msg.name,
      language: { code: msg.language },
      ...(msg.bodyParams?.length
        ? { components: [{ type: "body", parameters: msg.bodyParams.map((text) => ({ type: "text", text })) }] }
        : {}),
    },
  };
}

export async function sendMessage(opts: ClientOptions, msg: SendText | SendTemplate): Promise<{ wamid: string }> {
  if (!/^[0-9]{5,30}$/.test(opts.phoneNumberId)) throw new Error("Invalid phone number id");
  const data = await call(opts, `/${opts.phoneNumberId}/messages`, {
    method: "POST",
    body: JSON.stringify(buildMessagePayload(msg)),
  });
  const wamid = (data.messages as { id?: string }[] | undefined)?.[0]?.id;
  if (!wamid) throw new WhatsAppApiError("WhatsApp API returned no message id", 502);
  return { wamid };
}

/** Confirms the token works for this number; returns its display number. */
export async function verifyNumber(opts: ClientOptions): Promise<{ displayPhone: string; verifiedName: string }> {
  if (!/^[0-9]{5,30}$/.test(opts.phoneNumberId)) throw new Error("Invalid phone number id");
  const data = await call(opts, `/${opts.phoneNumberId}?fields=display_phone_number,verified_name`, { method: "GET" });
  return { displayPhone: String(data.display_phone_number ?? ""), verifiedName: String(data.verified_name ?? "") };
}
