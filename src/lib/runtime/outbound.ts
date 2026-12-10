import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendText } from "@/lib/runtime/ycloud-sender";

export async function logEvent(
  admin: SupabaseClient,
  ev: {
    workspaceId: string;
    conversationId?: string | null;
    type: string;
    level?: "debug" | "info" | "warn" | "error";
    payload?: Record<string, unknown>;
  },
) {
  const { error } = await admin.from("events").insert({
    workspace_id: ev.workspaceId,
    conversation_id: ev.conversationId ?? null,
    type: ev.type,
    level: ev.level ?? "info",
    payload: ev.payload ?? {},
  });
  if (error) console.error("[events] no se pudo registrar:", error.message);
}

/**
 * Envía por YCloud un mensaje outbound ya insertado (status 'queued') y
 * actualiza su estado: queda 'queued' con el wamid si YCloud lo acepta
 * (el estado real llega por webhook) o 'failed' con error_message.
 */
export async function deliverOutbound(admin: SupabaseClient, messageId: string): Promise<{ ok: boolean; error?: string }> {
  const { data: msg, error } = await admin
    .from("messages")
    .select("id, workspace_id, conversation_id, body, direction, conversations(business_phone, contacts(phone))")
    .eq("id", messageId)
    .single();
  if (error || !msg) return { ok: false, error: "Mensaje no encontrado." };

  const conv = (Array.isArray(msg.conversations) ? msg.conversations[0] : msg.conversations) as
    | { business_phone: string | null; contacts: { phone: string } | { phone: string }[] | null }
    | null;
  const contact = conv ? (Array.isArray(conv.contacts) ? conv.contacts[0] : conv.contacts) : null;
  const from = conv?.business_phone || process.env.YCLOUD_FROM_NUMBER || null;
  const to = contact?.phone ?? null;

  let result: Awaited<ReturnType<typeof sendText>>;
  if (!from || !to) {
    result = { ok: false, error: "Falta el número de negocio o el del contacto." };
  } else {
    result = await sendText({ from, to, body: msg.body ?? "" });
  }

  if (result.ok) {
    await admin
      .from("messages")
      .update({ status: "queued", wamid: result.wamid, error_message: null })
      .eq("id", messageId);
    return { ok: true };
  }

  await admin.from("messages").update({ status: "failed", error_message: result.error }).eq("id", messageId);
  await logEvent(admin, {
    workspaceId: msg.workspace_id,
    conversationId: msg.conversation_id,
    type: "send_error",
    level: "error",
    payload: { message_id: messageId, error: result.error },
  });
  return { ok: false, error: result.error };
}

const STATUS_RANK: Record<string, number> = { queued: 0, sent: 1, delivered: 2, read: 3, failed: 4 };

/** Webhook whatsapp.message.updated → actualiza el estado por wamid sin retroceder. */
export async function applyStatusUpdate(
  admin: SupabaseClient,
  workspaceId: string,
  update: { wamid: string; status: string; errorMessage: string | null },
) {
  if (!(update.status in STATUS_RANK)) return;
  const { data: msg } = await admin
    .from("messages")
    .select("id, status")
    .eq("workspace_id", workspaceId)
    .eq("wamid", update.wamid)
    .maybeSingle();
  if (!msg) return;
  const current = STATUS_RANK[msg.status ?? "queued"] ?? 0;
  if (STATUS_RANK[update.status] <= current) return;
  await admin
    .from("messages")
    .update({
      status: update.status,
      error_message: update.status === "failed" ? update.errorMessage ?? "Falló la entrega." : null,
    })
    .eq("id", msg.id);
}
