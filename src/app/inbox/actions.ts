"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { deliverOutbound } from "@/lib/runtime/outbound";
import { recordConversion, retryConversion } from "@/lib/runtime/conversions";
import { STAGES, type Stage } from "@/lib/inbox/funnel";

export type ActionResult = { ok: true } | { ok: false; error: string };

async function currentUserId() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  return { supabase, userId: typeof sub === "string" ? sub : null };
}

/** US-E1-7: encender/apagar la IA. RLS exige admin/manager/agent. */
export async function toggleAi(conversationId: string, enabled: boolean): Promise<ActionResult> {
  const { supabase, userId } = await currentUserId();
  if (!userId) return { ok: false, error: "Tu sesión expiró. Vuelve a iniciar sesión." };

  const { data, error } = await supabase
    .from("conversations")
    .update({ ai_enabled: enabled, state: enabled ? "ai_active" : "human_active" })
    .eq("id", conversationId)
    .select("id");
  if (error || !data?.length) return { ok: false, error: "No pudimos cambiar el estado de la IA." };

  revalidatePath("/inbox");
  return { ok: true };
}

/** Marca la conversación como leída al abrirla. */
export async function markRead(conversationId: string): Promise<void> {
  const { supabase, userId } = await currentUserId();
  if (!userId) return;
  await supabase.from("conversations").update({ unread_count: 0 }).eq("id", conversationId).gt("unread_count", 0);
}

/** US-E1-8: respuesta manual del agente. */
export async function sendReply(conversationId: string, body: string): Promise<ActionResult> {
  const text = body.trim();
  if (!text) return { ok: false, error: "Escribe un mensaje antes de enviar." };
  if (text.length > 4096) return { ok: false, error: "El mensaje es demasiado largo (máx. 4096 caracteres)." };

  const { supabase, userId } = await currentUserId();
  if (!userId) return { ok: false, error: "Tu sesión expiró. Vuelve a iniciar sesión." };

  const { data: conv } = await supabase
    .from("conversations")
    .select("id, workspace_id")
    .eq("id", conversationId)
    .maybeSingle();
  if (!conv) return { ok: false, error: "No encontramos esta conversación." };

  // El INSERT pasa por RLS: solo admin/manager/agent del workspace pueden enviar.
  const { data: inserted, error } = await supabase
    .from("messages")
    .insert({
      workspace_id: conv.workspace_id,
      conversation_id: conv.id,
      direction: "out",
      type: "text",
      body: text,
      status: "queued",
      sender_user_id: userId,
      meta: { sender: "human" },
    })
    .select("id")
    .single();
  if (error || !inserted) return { ok: false, error: "No tienes permiso para enviar mensajes aquí." };

  revalidatePath("/inbox");
  const delivery = await deliverWithAdmin(inserted.id);
  revalidatePath("/inbox");
  // El mensaje ya quedó en el hilo; si falló, se ve en rojo con "Reintentar".
  return delivery.ok ? { ok: true } : { ok: false, error: delivery.error };
}

/** Reintenta un outbound fallido de una conversación accesible. */
export async function retryMessage(messageId: string): Promise<ActionResult> {
  const { supabase, userId } = await currentUserId();
  if (!userId) return { ok: false, error: "Tu sesión expiró. Vuelve a iniciar sesión." };

  // RLS: solo se lee si pertenece a un workspace del usuario.
  const { data: msg } = await supabase
    .from("messages")
    .select("id, workspace_id, direction, status")
    .eq("id", messageId)
    .maybeSingle();
  if (!msg || msg.direction !== "out" || msg.status !== "failed") {
    return { ok: false, error: "Este mensaje no se puede reintentar." };
  }
  const { data: allowed } = await supabase.rpc("auth_has_role", {
    p_workspace: msg.workspace_id,
    p_roles: ["admin", "manager", "agent"],
  });
  if (!allowed) return { ok: false, error: "No tienes permiso para reenviar mensajes." };

  const delivery = await deliverWithAdmin(messageId, true);
  revalidatePath("/inbox");
  return delivery.ok ? { ok: true } : { ok: false, error: delivery.error };
}

async function deliverWithAdmin(messageId: string, resetToQueued = false): Promise<ActionResult> {
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return { ok: false, error: "El servidor no tiene configurado el envío de mensajes." };
  }
  if (resetToQueued) {
    await admin.from("messages").update({ status: "queued", error_message: null }).eq("id", messageId);
  }
  const res = await deliverOutbound(admin, messageId);
  return res.ok ? { ok: true } : { ok: false, error: res.error ?? "No se pudo enviar el mensaje." };
}

// ---------------------------------------------------------------------------
// Embudo de ventas + conversiones a Meta
// ---------------------------------------------------------------------------

function adminOrNull() {
  try {
    return createAdminClient();
  } catch {
    return null;
  }
}
const NO_SERVER = "El servidor no tiene configurada la conexión con la base de datos.";

/** Contacto de una conversación accesible (RLS limita a los workspaces del usuario). */
async function contactOf(supabase: Awaited<ReturnType<typeof createClient>>, conversationId: string) {
  const { data } = await supabase
    .from("conversations")
    .select("id, workspace_id, contact_id")
    .eq("id", conversationId)
    .maybeSingle();
  return data as { id: string; workspace_id: string; contact_id: string } | null;
}

/**
 * Mueve el contacto de etapa. Pasar a "Calificado" envía QualifiedLead a Meta
 * una sola vez por contacto. "Cliente" se marca con registerSale (lleva monto).
 */
export async function setStage(conversationId: string, stage: Stage): Promise<ActionResult> {
  if (!STAGES.includes(stage)) return { ok: false, error: "Etapa no válida." };
  if (stage === "customer") return { ok: false, error: "Para marcar como cliente, registra la venta con su monto." };

  const { supabase, userId } = await currentUserId();
  if (!userId) return { ok: false, error: "Tu sesión expiró. Vuelve a iniciar sesión." };
  const conv = await contactOf(supabase, conversationId);
  if (!conv) return { ok: false, error: "No encontramos esta conversación." };

  // El UPDATE pasa por RLS: solo admin/manager/agent pueden mover etapas.
  const { data, error } = await supabase.from("contacts").update({ stage }).eq("id", conv.contact_id).select("id");
  if (error || !data?.length) return { ok: false, error: "No tienes permiso para cambiar la etapa." };

  if (stage === "qualified") {
    const admin = adminOrNull();
    if (!admin) return { ok: false, error: `Etapa guardada, pero no se envió a Meta: ${NO_SERVER}` };
    const res = await recordConversion(admin, {
      workspaceId: conv.workspace_id,
      contactId: conv.contact_id,
      conversationId: conv.id,
      eventName: "QualifiedLead",
      dedupeKey: `ql:${conv.contact_id}`,
      createdBy: userId,
    });
    revalidatePath("/inbox");
    revalidatePath("/pipeline");
    if (res.status === "failed") return { ok: false, error: `Etapa guardada, pero Meta: ${res.message}` };
    return { ok: true };
  }
  revalidatePath("/inbox");
  revalidatePath("/pipeline");
  return { ok: true };
}

/** Registra una venta: etapa Cliente + evento Purchase con su monto a Meta. */
export async function registerSale(
  conversationId: string,
  amount: number,
  idempotencyKey: string,
  currency = "USD",
): Promise<ActionResult> {
  const value = Math.round(Number(amount) * 100) / 100;
  if (!Number.isFinite(value) || value <= 0) return { ok: false, error: "Escribe un monto mayor que 0." };
  if (value > 1_000_000) return { ok: false, error: "El monto parece demasiado alto." };
  if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, error: "Moneda no válida." };
  if (!/^[0-9a-f-]{16,64}$/i.test(idempotencyKey)) return { ok: false, error: "Solicitud no válida." };

  const { supabase, userId } = await currentUserId();
  if (!userId) return { ok: false, error: "Tu sesión expiró. Vuelve a iniciar sesión." };
  const conv = await contactOf(supabase, conversationId);
  if (!conv) return { ok: false, error: "No encontramos esta conversación." };

  const { data, error } = await supabase
    .from("contacts")
    .update({ stage: "customer", deal_value: value })
    .eq("id", conv.contact_id)
    .select("id");
  if (error || !data?.length) return { ok: false, error: "No tienes permiso para registrar ventas." };

  const admin = adminOrNull();
  if (!admin) return { ok: false, error: `Venta guardada, pero no se envió a Meta: ${NO_SERVER}` };
  const res = await recordConversion(admin, {
    workspaceId: conv.workspace_id,
    contactId: conv.contact_id,
    conversationId: conv.id,
    eventName: "Purchase",
    dedupeKey: `purchase:${conv.contact_id}:${idempotencyKey}`,
    value,
    currency,
    createdBy: userId,
  });
  revalidatePath("/inbox");
  revalidatePath("/pipeline");
  if (res.status === "failed") return { ok: false, error: `Venta guardada, pero Meta: ${res.message}` };
  return { ok: true };
}

/** Reintenta el envío a Meta de una conversión fallida. */
export async function retryConversionAction(conversionId: string): Promise<ActionResult> {
  const { supabase, userId } = await currentUserId();
  if (!userId) return { ok: false, error: "Tu sesión expiró. Vuelve a iniciar sesión." };
  const { data: row } = await supabase
    .from("conversion_events")
    .select("id, workspace_id")
    .eq("id", conversionId)
    .maybeSingle();
  if (!row) return { ok: false, error: "No encontramos la conversión." };
  const { data: allowed } = await supabase.rpc("auth_has_role", {
    p_workspace: row.workspace_id,
    p_roles: ["admin", "manager", "agent"],
  });
  if (!allowed) return { ok: false, error: "No tienes permiso para reenviar conversiones." };

  const admin = adminOrNull();
  if (!admin) return { ok: false, error: NO_SERVER };
  const res = await retryConversion(admin, conversionId);
  revalidatePath("/inbox");
  return res.ok ? { ok: true } : { ok: false, error: res.message };
}
