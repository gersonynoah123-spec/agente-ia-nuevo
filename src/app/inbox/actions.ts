"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { deliverOutbound } from "@/lib/runtime/outbound";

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
