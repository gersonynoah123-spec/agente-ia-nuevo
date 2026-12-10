import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { chatCompletion, openRouterConfigured, type ChatMessage } from "@/lib/runtime/openrouter";
import { deliverOutbound, logEvent } from "@/lib/runtime/outbound";

const DEFAULT_PROMPT =
  "Eres el asistente de WhatsApp de {{business.name}}. Responde en el idioma del cliente, " +
  "de forma breve, amable y clara (máximo 3 frases). Si no sabes algo o el cliente pide " +
  "hablar con una persona, dile que un miembro del equipo le responderá pronto. " +
  "No inventes precios, plazos ni datos que no te hayan dado.";

const HISTORY_LIMIT = 20;

/**
 * US-E1-4: genera la respuesta de la IA para una conversación y la envía.
 * Nunca envía texto vacío ni de error al contacto: si algo falla, registra
 * el evento y deja la conversación lista para que la atienda un humano.
 */
export async function replyWithAi(admin: SupabaseClient, args: { workspaceId: string; conversationId: string }) {
  const { workspaceId, conversationId } = args;

  if (!openRouterConfigured()) {
    await logEvent(admin, {
      workspaceId,
      conversationId,
      type: "llm_usage",
      level: "warn",
      payload: { skipped: true, reason: "openrouter_not_configured" },
    });
    return;
  }

  // Re-chequear el toggle: el agente pudo apagar la IA mientras tanto.
  const { data: conv } = await admin
    .from("conversations")
    .select("ai_enabled, contacts(name), workspaces(name, settings)")
    .eq("id", conversationId)
    .single();
  if (!conv?.ai_enabled) return;

  const ws = (Array.isArray(conv.workspaces) ? conv.workspaces[0] : conv.workspaces) as
    | { name: string; settings: Record<string, unknown> | null }
    | null;
  const contact = (Array.isArray(conv.contacts) ? conv.contacts[0] : conv.contacts) as { name: string | null } | null;

  const template =
    (typeof ws?.settings?.ai_system_prompt === "string" && ws.settings.ai_system_prompt) ||
    process.env.AI_SYSTEM_PROMPT ||
    DEFAULT_PROMPT;
  const vars: Record<string, string> = {
    "business.name": ws?.name ?? "nuestro negocio",
    "contact.name": contact?.name ?? "",
  };
  const system = template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k: string) => vars[k] ?? "");

  const { data: history } = await admin
    .from("messages")
    .select("direction, body, status")
    .eq("conversation_id", conversationId)
    .not("body", "is", null)
    .order("created_at", { ascending: false })
    .limit(HISTORY_LIMIT);

  const turns: ChatMessage[] = (history ?? [])
    .reverse()
    .filter((m) => m.direction === "in" || m.status !== "failed")
    .map((m) => ({ role: m.direction === "in" ? "user" : "assistant", content: m.body as string }));

  const result = await chatCompletion([{ role: "system", content: system }, ...turns]);

  if (!result.ok) {
    await logEvent(admin, {
      workspaceId,
      conversationId,
      type: "llm_usage",
      level: "error",
      payload: { error: result.error, status: result.status ?? null, latency_ms: result.latencyMs },
    });
    return;
  }

  await logEvent(admin, {
    workspaceId,
    conversationId,
    type: "llm_usage",
    payload: { model: result.model, usage: result.usage, latency_ms: result.latencyMs },
  });

  const { data: inserted, error } = await admin
    .from("messages")
    .insert({
      workspace_id: workspaceId,
      conversation_id: conversationId,
      direction: "out",
      type: "text",
      body: result.text,
      status: "queued",
      sender_user_id: null,
      meta: { sender: "ai", model: result.model },
    })
    .select("id")
    .single();
  if (error || !inserted) {
    await logEvent(admin, {
      workspaceId,
      conversationId,
      type: "send_error",
      level: "error",
      payload: { error: error?.message ?? "insert_failed" },
    });
    return;
  }

  await deliverOutbound(admin, inserted.id);
}
