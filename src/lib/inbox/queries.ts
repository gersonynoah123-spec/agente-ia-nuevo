import "server-only";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import type { Stage } from "@/lib/inbox/funnel";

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

export type FunnelInfo = {
  stage: Stage;
  fromAd: boolean;
  dealValue: number | null;
  conversions: {
    id: string;
    eventName: "QualifiedLead" | "Purchase";
    value: number | null;
    currency: string;
    status: "pending" | "sent" | "failed" | "skipped";
    errorMessage: string | null;
    createdAt: string;
  }[];
};

export type Thread = {
  conversation: ConversationItem;
  messages: ThreadMessage[];
  funnel: FunnelInfo | null;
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
  "id, contact_id, ai_enabled, state, unread_count, last_message_at, last_message_preview, contacts(name, phone)";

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

  const funnel = await getFunnel(supabase, String((conv as Record<string, unknown>).contact_id ?? ""));

  return {
    conversation: toItem(conv as Record<string, unknown>),
    funnel,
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

async function getFunnel(supabase: Awaited<ReturnType<typeof createClient>>, contactId: string): Promise<FunnelInfo | null> {
  if (!contactId) return null;
  const [{ data: contact }, { data: events }] = await Promise.all([
    supabase.from("contacts").select("stage, ctwa_clid, ad_source_id, deal_value").eq("id", contactId).maybeSingle(),
    supabase
      .from("conversion_events")
      .select("id, event_name, value, currency, status, error_message, created_at")
      .eq("contact_id", contactId)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);
  if (!contact) return null;
  return {
    stage: contact.stage as Stage,
    fromAd: Boolean(contact.ctwa_clid || contact.ad_source_id),
    dealValue: contact.deal_value == null ? null : Number(contact.deal_value),
    conversions: (events ?? []).map((e) => ({
      id: e.id,
      eventName: e.event_name,
      value: e.value == null ? null : Number(e.value),
      currency: e.currency,
      status: e.status,
      errorMessage: e.error_message,
      createdAt: e.created_at,
    })),
  };
}

export type PipelineCard = {
  contactId: string;
  conversationId: string | null;
  name: string | null;
  phone: string;
  stage: Stage;
  fromAd: boolean;
  dealValue: number | null;
  lastMessageAt: string | null;
};

/** Contactos del workspace agrupables por etapa (RLS limita al usuario). */
export async function listPipeline(
  workspaceId: string,
): Promise<{ ok: true; cards: PipelineCard[] } | { ok: false }> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("contacts")
    .select("id, name, phone, stage, ctwa_clid, ad_source_id, deal_value, updated_at, conversations(id, last_message_at)")
    .eq("workspace_id", workspaceId)
    .order("updated_at", { ascending: false })
    .limit(500);
  if (error || !data) return { ok: false };
  return {
    ok: true,
    cards: data.map((c) => {
      const conv = one(c.conversations as { id: string; last_message_at: string | null }[] | null);
      return {
        contactId: c.id,
        conversationId: conv?.id ?? null,
        name: c.name,
        phone: c.phone,
        stage: c.stage as Stage,
        fromAd: Boolean(c.ctwa_clid || c.ad_source_id),
        dealValue: c.deal_value == null ? null : Number(c.deal_value),
        lastMessageAt: conv?.last_message_at ?? null,
      };
    }),
  };
}
