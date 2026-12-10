import "server-only";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Lecturas del inbox con la sesión del usuario: RLS limita todo a sus workspaces.

export type ConversationState =
  | "ai_active"
  | "human_active"
  | "handoff_pending"
  | "waiting_reply"
  | "paused"
  | "closed";

export type ConversationItem = {
  id: string;
  aiEnabled: boolean;
  state: ConversationState;
  unreadCount: number;
  lastMessageAt: string | null;
  preview: string | null;
  contactName: string | null;
  contactPhone: string;
};

export type ThreadMessage = {
  id: string;
  direction: "in" | "out";
  type: string;
  body: string | null;
  status: "queued" | "sent" | "delivered" | "read" | "failed" | null;
  errorMessage: string | null;
  sender: "contact" | "ai" | "human";
  createdAt: string;
};

export type Thread = {
  conversation: ConversationItem;
  messages: ThreadMessage[];
};

type ContactRel = { name: string | null; phone: string } | { name: string | null; phone: string }[] | null;
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

function toItem(row: Record<string, unknown>): ConversationItem {
  const contact = one(row.contacts as ContactRel);
  return {
    id: String(row.id),
    aiEnabled: Boolean(row.ai_enabled),
    state: row.state as ConversationState,
    unreadCount: Number(row.unread_count ?? 0),
    lastMessageAt: (row.last_message_at as string | null) ?? null,
    preview: (row.last_message_preview as string | null) ?? null,
    contactName: contact?.name ?? null,
    contactPhone: contact?.phone ?? "",
  };
}

const CONVERSATION_COLUMNS =
  "id, ai_enabled, state, unread_count, last_message_at, last_message_preview, contacts(name, phone)";

export async function listConversations(
  workspaceId: string,
): Promise<{ ok: true; items: ConversationItem[] } | { ok: false }> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("conversations")
    .select(CONVERSATION_COLUMNS)
    .eq("workspace_id", workspaceId)
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(100);
  if (error || !data) return { ok: false };
  return { ok: true, items: data.map((r) => toItem(r as Record<string, unknown>)) };
}

export async function getThread(workspaceId: string, conversationId: string): Promise<Thread | null> {
  await connection();
  const supabase = await createClient();
  const { data: conv } = await supabase
    .from("conversations")
    .select(CONVERSATION_COLUMNS)
    .eq("workspace_id", workspaceId)
    .eq("id", conversationId)
    .maybeSingle();
  if (!conv) return null;

  const { data: msgs } = await supabase
    .from("messages")
    .select("id, direction, type, body, status, error_message, sender_user_id, created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .limit(300);

  return {
    conversation: toItem(conv as Record<string, unknown>),
    messages: (msgs ?? []).map((m) => ({
      id: m.id,
      direction: m.direction,
      type: m.type,
      body: m.body,
      status: m.status,
      errorMessage: m.error_message,
      sender: m.direction === "in" ? "contact" : m.sender_user_id ? "human" : "ai",
      createdAt: m.created_at,
    })),
  };
}
