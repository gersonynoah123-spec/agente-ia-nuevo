import "server-only";
import crypto from "node:crypto";

// ---------------------------------------------------------------------------
// Firma del webhook (BLUEPRINT §4.1.1)
// Header: "YCloud-Signature: t={timestamp},s={hex hmac}"
// HMAC-SHA256 sobre `${t}.${rawBody}` con el secreto del endpoint.
// ---------------------------------------------------------------------------
const REPLAY_TOLERANCE_MS = 5 * 60 * 1000;

export type SignatureResult = { ok: true } | { ok: false; reason: string };

export function verifyYCloudSignature(args: {
  rawBody: string;
  signatureHeader: string | null;
  secret: string;
  now?: number;
}): SignatureResult {
  if (!args.signatureHeader) return { ok: false, reason: "missing_signature" };

  const parts = new Map<string, string>();
  for (const kv of args.signatureHeader.split(",")) {
    const i = kv.indexOf("=");
    if (i > 0) parts.set(kv.slice(0, i).trim(), kv.slice(i + 1).trim());
  }
  const t = Number(parts.get("t"));
  const sig = parts.get("s");
  if (!Number.isFinite(t) || t <= 0 || !sig) {
    return { ok: false, reason: "malformed_signature" };
  }

  const now = args.now ?? Date.now();
  if (Math.abs(now - t * 1000) > REPLAY_TOLERANCE_MS) {
    return { ok: false, reason: "timestamp_out_of_tolerance" };
  }

  const expected = crypto
    .createHmac("sha256", args.secret)
    .update(`${t}.${args.rawBody}`)
    .digest("hex");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, reason: "signature_mismatch" };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Normalizador (BLUEPRINT §4.1.3) — solo lo que usa el Epic 1.
// ---------------------------------------------------------------------------

/**
 * E.164 con "+". YCloud manda el número con código de país; a veces sin "+".
 * No se antepone un país por defecto: eso corrompería números de otros países.
 */
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/[^\d]/g, "");
  if (digits.length < 6 || digits.length > 16) return null;
  return `+${digits}`;
}

const MEDIA_TYPES = ["image", "audio", "video", "document", "sticker"] as const;
type DbMessageType = "text" | (typeof MEDIA_TYPES)[number] | "location" | "system";

export interface InboundMessage {
  from: string;
  to: string | null;
  type: DbMessageType;
  text: string | null;
  contactName: string | null;
  wamid: string;
  sentAt: string | null;
  media: { kind: string; link?: string; mimeType?: string; caption?: string } | null;
  /** Clic de un anuncio Click-to-WhatsApp (solo en el primer mensaje tras el clic). */
  referral: AdReferral | null;
}

export interface AdReferral {
  ctwaClid: string | null;
  sourceId: string | null;
  sourceUrl: string | null;
  sourceType: string | null;
}

/** YCloud anida el referral de Meta en `whatsappInboundMessage.referral` (snake_case). */
export function parseReferral(v: unknown): AdReferral | null {
  if (!isObj(v)) return null;
  const r: AdReferral = {
    ctwaClid: str(v.ctwa_clid) ?? str(v.ctwaClid),
    sourceId: str(v.source_id) ?? str(v.sourceId),
    sourceUrl: str(v.source_url) ?? str(v.sourceUrl),
    sourceType: str(v.source_type) ?? str(v.sourceType),
  };
  return r.ctwaClid || r.sourceId || r.sourceUrl ? r : null;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null;
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);

export type ParsedWebhook =
  | { kind: "inbound"; message: InboundMessage }
  | { kind: "status"; wamid: string; status: string; errorMessage: string | null }
  | { kind: "ignored"; eventType: string }
  | { kind: "invalid"; reason: string };

export function parseYCloudWebhook(payload: unknown): ParsedWebhook {
  if (!isObj(payload)) return { kind: "invalid", reason: "payload_not_object" };
  const eventType = str(payload.type) ?? "unknown";

  if (eventType === "whatsapp.inbound_message.received") {
    const m = payload.whatsappInboundMessage;
    if (!isObj(m)) return { kind: "invalid", reason: "missing_inbound_message" };
    const wamid = str(m.wamid);
    const fromRaw = str(m.from);
    if (!wamid || !fromRaw) return { kind: "invalid", reason: "missing_wamid_or_from" };
    const from = normalizePhone(fromRaw);
    if (!from) return { kind: "invalid", reason: "invalid_from_phone" };

    const rawType = str(m.type) ?? "text";
    let type: DbMessageType = "system";
    let text: string | null = null;
    let media: InboundMessage["media"] = null;

    if (rawType === "text") {
      type = "text";
      text = isObj(m.text) ? str(m.text.body) : null;
    } else if ((MEDIA_TYPES as readonly string[]).includes(rawType)) {
      type = rawType as DbMessageType;
      const node = isObj(m[rawType]) ? (m[rawType] as Obj) : {};
      media = {
        kind: rawType,
        link: str(node.link) ?? undefined,
        mimeType: str(node.mime_type) ?? undefined,
        caption: str(node.caption) ?? undefined,
      };
      text = str(node.caption);
    } else if (rawType === "location") {
      type = "location";
    } else if (rawType === "interactive" && isObj(m.interactive)) {
      type = "text";
      const it = m.interactive;
      const reply = isObj(it.button_reply) ? it.button_reply : isObj(it.list_reply) ? it.list_reply : null;
      text = reply ? str(reply.title) : null;
    }

    const toRaw = str(m.to);
    return {
      kind: "inbound",
      message: {
        from,
        to: toRaw ? normalizePhone(toRaw) : null,
        type,
        text,
        contactName: isObj(m.customerProfile) ? str(m.customerProfile.name) : null,
        wamid,
        sentAt: str(m.sendTime) ?? str(payload.createTime),
        media,
        referral: parseReferral(m.referral),
      },
    };
  }

  if (eventType === "whatsapp.message.updated") {
    const m = payload.whatsappMessage;
    if (!isObj(m)) return { kind: "invalid", reason: "missing_whatsapp_message" };
    const wamid = str(m.wamid);
    const status = str(m.status);
    if (!wamid || !status) return { kind: "invalid", reason: "missing_wamid_or_status" };
    return { kind: "status", wamid, status, errorMessage: str(m.errorMessage) };
  }

  // Echoes (whatsapp.smb.message.echoes) y cualquier otro evento: se ignoran.
  return { kind: "ignored", eventType };
}
