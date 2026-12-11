import "server-only";
import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AdReferral } from "@/lib/runtime/ycloud-webhook";
import { logEvent } from "@/lib/runtime/outbound";

// ---------------------------------------------------------------------------
// Embudo + Conversions API de Meta para mensajería (Click-to-WhatsApp).
// Doc: developers.facebook.com/documentation/ads-commerce/conversions-api/business-messaging
//   POST https://graph.facebook.com/{v}/{DATASET_ID}/events
//   action_source "business_messaging", messaging_channel "whatsapp",
//   user_data { whatsapp_business_account_id, ctwa_clid }.
// Meta NO deduplica estos eventos: la tabla conversion_events lleva una
// clave única por evento y nunca se reenvía uno ya aceptado.
// ---------------------------------------------------------------------------

export type ConversionEventName = "QualifiedLead" | "Purchase";

type ConversionRow = {
  id: string;
  workspace_id: string;
  contact_id: string;
  conversation_id: string | null;
  event_name: ConversionEventName;
  value: number | null;
  currency: string;
  ctwa_clid: string | null;
  status: "pending" | "sent" | "failed" | "skipped";
  attempts: number;
  event_time: string;
  claimed_at: string | null;
};

const MAX_EVENT_AGE_MS = 7 * 24 * 60 * 60 * 1000; // Meta rechaza eventos de más de 7 días
const STUCK_AFTER_MS = 2 * 60 * 1000; // un envío "en curso" más viejo que esto se considera colgado

/** Un envío reclamado hace más de STUCK_AFTER_MS se considera colgado y se puede volver a reclamar. */
function isStuck(claimedAt: string | null): boolean {
  return !claimedAt || Date.now() - new Date(claimedAt).getTime() > STUCK_AFTER_MS;
}

/** Guarda en el contacto el último clic de anuncio (atribución last-touch). */
export async function saveAdReferral(
  admin: SupabaseClient,
  workspaceId: string,
  conversationId: string,
  referral: AdReferral,
  clickedAt: string | null,
) {
  const { data: conv, error } = await admin
    .from("conversations")
    .select("contact_id")
    .eq("workspace_id", workspaceId)
    .eq("id", conversationId)
    .maybeSingle();
  if (error || !conv) throw new Error(error?.message ?? "conversation_not_found");

  const patch: Record<string, unknown> = {
    ad_source_id: referral.sourceId,
    ad_source_url: referral.sourceUrl,
    ad_clicked_at: clickedAt ?? new Date().toISOString(),
    source: "ctwa_ad",
  };
  // Un clic sin ctwa_clid (p. ej. anuncio en Estados) no borra el anterior.
  if (referral.ctwaClid) patch.ctwa_clid = referral.ctwaClid;

  const { error: upErr } = await admin.from("contacts").update(patch).eq("id", conv.contact_id);
  if (upErr) throw new Error(upErr.message);
}

export function metaCapiConfigured(): boolean {
  return Boolean(process.env.META_CAPI_ACCESS_TOKEN && process.env.META_DATASET_ID && process.env.META_WABA_ID);
}

/**
 * Registra una conversión (idempotente por dedupe_key) y la envía a Meta.
 * Si ya existe con esa clave, no crea otra: solo reintenta si había fallado.
 */
export async function recordConversion(
  admin: SupabaseClient,
  args: {
    workspaceId: string;
    contactId: string;
    conversationId: string | null;
    eventName: ConversionEventName;
    dedupeKey: string;
    value?: number | null;
    currency?: string;
    createdBy?: string | null;
  },
): Promise<{ ok: boolean; status: ConversionRow["status"]; message: string }> {
  const { data: contact, error: cErr } = await admin
    .from("contacts")
    .select("id, phone, ctwa_clid")
    .eq("workspace_id", args.workspaceId)
    .eq("id", args.contactId)
    .maybeSingle();
  if (cErr || !contact) return { ok: false, status: "failed", message: "No encontramos el contacto." };

  const { data: inserted, error } = await admin
    .from("conversion_events")
    .insert({
      workspace_id: args.workspaceId,
      contact_id: args.contactId,
      conversation_id: args.conversationId,
      event_name: args.eventName,
      value: args.value ?? null,
      currency: args.currency ?? "USD",
      ctwa_clid: contact.ctwa_clid,
      dedupe_key: args.dedupeKey,
      created_by: args.createdBy ?? null,
    })
    .select("*")
    .maybeSingle();

  let row = inserted as ConversionRow | null;
  if (error) {
    if (error.code !== "23505") return { ok: false, status: "failed", message: "No pudimos registrar la conversión." };
    // Ya existía (doble clic o reenvío): se reutiliza la fila.
    const { data: existing } = await admin
      .from("conversion_events")
      .select("*")
      .eq("workspace_id", args.workspaceId)
      .eq("dedupe_key", args.dedupeKey)
      .maybeSingle();
    row = existing as ConversionRow | null;
    if (!row) return { ok: false, status: "failed", message: "No pudimos registrar la conversión." };
    if (row.status === "sent") return { ok: true, status: "sent", message: "Ya se había enviado a Meta." };
    if (row.status === "skipped") return { ok: true, status: "skipped", message: "No se envía a Meta (sin anuncio)." };
    // Otra solicitud ya lo está enviando: no se manda dos veces (Meta no deduplica).
    if (row.status === "pending" && row.attempts > 0 && !isStuck(row.claimed_at)) {
      return { ok: true, status: "pending", message: "El envío a Meta ya está en curso." };
    }
  }
  if (!row) return { ok: false, status: "failed", message: "No pudimos registrar la conversión." };

  return sendConversion(admin, row, contact.phone as string);
}

/** Reintenta una conversión fallida o pendiente. */
export async function retryConversion(admin: SupabaseClient, conversionId: string) {
  const { data: row } = await admin.from("conversion_events").select("*").eq("id", conversionId).maybeSingle();
  if (!row) return { ok: false, status: "failed" as const, message: "No encontramos la conversión." };
  if (row.status === "sent") return { ok: true, status: "sent" as const, message: "Ya se había enviado a Meta." };
  // Un envío en curso (pending con intento) solo se reintenta si quedó colgado.
  if (row.status === "pending" && row.attempts > 0 && !isStuck(row.claimed_at as string | null)) {
    return { ok: true, status: "pending" as const, message: "El envío a Meta ya está en curso." };
  }
  const { data: contact } = await admin.from("contacts").select("phone, ctwa_clid").eq("id", row.contact_id).maybeSingle();
  // Toma el clic más reciente por si llegó después de registrar la conversión.
  const fresh = { ...(row as ConversionRow), ctwa_clid: (row.ctwa_clid as string | null) ?? contact?.ctwa_clid ?? null };
  return sendConversion(admin, fresh, (contact?.phone as string) ?? "");
}

async function sendConversion(
  admin: SupabaseClient,
  row: ConversionRow,
  phone: string,
): Promise<{ ok: boolean; status: ConversionRow["status"]; message: string }> {
  const finish = async (
    status: ConversionRow["status"],
    message: string,
    extra: Record<string, unknown> = {},
  ) => {
    await admin
      .from("conversion_events")
      .update({
        status,
        error_message: status === "sent" ? null : message,
        ctwa_clid: row.ctwa_clid,
        ...extra,
      })
      .eq("id", row.id);
    if (status === "failed") {
      await logEvent(admin, {
        workspaceId: row.workspace_id,
        conversationId: row.conversation_id,
        type: "meta_capi_error",
        level: "error",
        payload: { conversion_id: row.id, event: row.event_name, error: message },
      });
    }
    return { ok: status === "sent", status, message };
  };

  // Reclamo atómico: solo la solicitud que incrementa `attempts` desde el valor
  // que leyó puede enviar. Dos solicitudes simultáneas nunca envían ambas.
  // Una fila "pending" solo se puede reclamar si su reclamo anterior quedó colgado.
  const stuckBefore = new Date(Date.now() - STUCK_AFTER_MS).toISOString();
  const { data: claimed } = await admin
    .from("conversion_events")
    .update({ attempts: row.attempts + 1, status: "pending", claimed_at: new Date().toISOString() })
    .eq("id", row.id)
    .eq("attempts", row.attempts)
    .or(`status.eq.failed,and(status.eq.pending,claimed_at.is.null),and(status.eq.pending,claimed_at.lt.${stuckBefore})`)
    .select("id");
  if (!claimed?.length) {
    return { ok: true, status: "pending", message: "El envío a Meta ya está en curso." };
  }

  if (!metaCapiConfigured()) {
    return finish("failed", "Falta configurar META_CAPI_ACCESS_TOKEN, META_DATASET_ID o META_WABA_ID.");
  }
  const pageId = process.env.META_PAGE_ID || null;
  if (!row.ctwa_clid && !pageId) {
    return finish("skipped", "El contacto no llegó desde un anuncio (sin ctwa_clid); no se envía a Meta.");
  }
  const eventTime = new Date(row.event_time).getTime();
  if (Date.now() - eventTime > MAX_EVENT_AGE_MS) {
    return finish("failed", "Meta no acepta eventos de más de 7 días.");
  }

  const userData: Record<string, unknown> = { whatsapp_business_account_id: process.env.META_WABA_ID };
  if (row.ctwa_clid) {
    userData.ctwa_clid = row.ctwa_clid;
  } else {
    // Sin clic: Meta solo atribuye interacciones de los últimos 7 días por Page + teléfono hasheado.
    userData.page_id = pageId;
    const digits = phone.replace(/\D/g, "");
    if (digits) userData.ph = [crypto.createHash("sha256").update(digits).digest("hex")];
  }

  const event: Record<string, unknown> = {
    event_name: row.event_name,
    event_time: Math.floor(eventTime / 1000),
    event_id: row.id,
    action_source: "business_messaging",
    messaging_channel: "whatsapp",
    user_data: userData,
  };
  if (row.event_name === "Purchase") {
    event.custom_data = { currency: row.currency, value: Number(row.value) };
  }

  const body: Record<string, unknown> = { data: [event] };
  if (process.env.META_PARTNER_AGENT) body.partner_agent = process.env.META_PARTNER_AGENT;
  // Con código de prueba, el evento aparece en "Probar eventos" y no cuenta para las campañas.
  if (process.env.META_TEST_EVENT_CODE) body.test_event_code = process.env.META_TEST_EVENT_CODE;

  const version = process.env.META_GRAPH_VERSION || "v27.0";
  const base = (process.env.META_GRAPH_BASE || "https://graph.facebook.com").replace(/\/+$/, "");
  try {
    const res = await fetch(`${base}/${version}/${process.env.META_DATASET_ID}/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.META_CAPI_ACCESS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const err = (data.error ?? {}) as Record<string, unknown>;
      const msg = typeof err.message === "string" ? err.message : `HTTP ${res.status}`;
      return finish("failed", `Meta rechazó el evento: ${msg}`, { meta_response: data });
    }
    return finish("sent", "Enviado a Meta.", { meta_response: data, sent_at: new Date().toISOString() });
  } catch (e) {
    return finish("failed", `No se pudo contactar a Meta: ${(e as Error).message}`);
  }
}
