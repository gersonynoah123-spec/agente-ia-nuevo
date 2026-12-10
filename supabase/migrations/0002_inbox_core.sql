-- ============================================================================
-- 0002 · Inbox core: contactos, conversaciones, mensajes y eventos
-- Alcance: Epic 1 (US-E1-2 … US-E1-8). Fuente: BLUEPRINT §3.2, §3.4, §3.5,
-- §3.9 (events) y §3.10 (RLS).
-- Diferido a epics posteriores: message_batches (E2), templates (E4),
-- integrations cifradas (E7/E8). Por eso messages aún no tiene batch_id ni
-- template_id.
-- Se aplica en una transacción; falla si algún objeto ya existe.
-- ============================================================================
BEGIN;

-- --- Enums ---------------------------------------------------------------------
CREATE TYPE public.conversation_state AS ENUM (
  'ai_active', 'human_active', 'handoff_pending', 'waiting_reply', 'paused', 'closed'
);
CREATE TYPE public.conversation_channel AS ENUM ('whatsapp');
CREATE TYPE public.message_direction AS ENUM ('in', 'out');
CREATE TYPE public.message_type AS ENUM (
  'text', 'audio', 'image', 'document', 'video', 'sticker', 'location', 'template', 'system'
);
CREATE TYPE public.message_status AS ENUM ('queued', 'sent', 'delivered', 'read', 'failed');
CREATE TYPE public.contact_stage AS ENUM ('new', 'engaged', 'qualified', 'customer', 'lost');

-- --- contacts (dedupe por teléfono E.164) ---------------------------------------
CREATE TABLE public.contacts (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  phone         TEXT NOT NULL CHECK (phone ~ '^\+[0-9]{6,16}$'),
  name          TEXT,
  email         TEXT,
  source        TEXT,
  owner_id      UUID REFERENCES public.users(id) ON DELETE SET NULL,
  stage         public.contact_stage DEFAULT 'new' NOT NULL,
  tags          TEXT[] DEFAULT '{}'::text[] NOT NULL,
  custom_fields JSONB DEFAULT '{}'::jsonb NOT NULL,
  opt_in        BOOLEAN DEFAULT FALSE NOT NULL,
  opt_in_at     TIMESTAMPTZ,
  hl_contact_id TEXT,
  created_at    TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at    TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  CONSTRAINT uq_contacts_workspace_phone UNIQUE (workspace_id, phone)
);
CREATE INDEX idx_contacts_workspace ON public.contacts(workspace_id);
CREATE TRIGGER trg_contacts_updated_at
  BEFORE UPDATE ON public.contacts FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- --- conversations (toggle IA + estado + ventana 24h) ----------------------------
CREATE TABLE public.conversations (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id      UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  contact_id        UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  channel           public.conversation_channel DEFAULT 'whatsapp' NOT NULL,
  state             public.conversation_state DEFAULT 'ai_active' NOT NULL,
  ai_enabled        BOOLEAN DEFAULT TRUE NOT NULL,
  assigned_to       UUID REFERENCES public.users(id) ON DELETE SET NULL,
  business_phone    TEXT,                 -- número de negocio (to del inbound), remitente de las respuestas
  last_message_at   TIMESTAMPTZ,
  last_message_preview TEXT,
  window_expires_at TIMESTAMPTZ,
  unread_count      INT DEFAULT 0 NOT NULL,
  created_at        TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at        TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  CONSTRAINT uq_conversations_contact UNIQUE (workspace_id, contact_id, channel)
);
CREATE INDEX idx_conversations_inbox ON public.conversations(workspace_id, last_message_at DESC);
CREATE INDEX idx_conversations_state ON public.conversations(workspace_id, state);
CREATE TRIGGER trg_conversations_updated_at
  BEFORE UPDATE ON public.conversations FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- --- messages ---------------------------------------------------------------------
CREATE TABLE public.messages (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id    UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  direction       public.message_direction NOT NULL,
  type            public.message_type NOT NULL DEFAULT 'text',
  body            TEXT,
  media           JSONB,
  wamid           TEXT,
  status          public.message_status,
  error_message   TEXT,
  sender_user_id  UUID REFERENCES public.users(id) ON DELETE SET NULL,
  meta            JSONB DEFAULT '{}'::jsonb NOT NULL,
  created_at      TIMESTAMPTZ DEFAULT NOW() NOT NULL
);
CREATE UNIQUE INDEX uq_messages_wamid ON public.messages(workspace_id, wamid) WHERE wamid IS NOT NULL;
CREATE INDEX idx_messages_conversation ON public.messages(conversation_id, created_at DESC);
CREATE INDEX idx_messages_workspace    ON public.messages(workspace_id, created_at DESC);

-- --- events (observabilidad) ------------------------------------------------------
CREATE TABLE public.events (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id    UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE SET NULL,
  type            TEXT NOT NULL,
  level           TEXT NOT NULL DEFAULT 'info' CHECK (level IN ('debug','info','warn','error')),
  payload         JSONB DEFAULT '{}'::jsonb NOT NULL,
  created_at      TIMESTAMPTZ DEFAULT NOW() NOT NULL
);
CREATE INDEX idx_events_workspace    ON public.events(workspace_id, created_at DESC);
CREATE INDEX idx_events_conversation ON public.events(conversation_id, created_at DESC);

-- ============================================================================
-- Ingreso atómico del inbound (US-E1-3). Solo lo llama el servidor con la
-- clave secreta (service_role). Upsert de contacto y conversación + insert del
-- mensaje con dedupe por wamid + contadores, en una sola llamada.
-- ============================================================================
CREATE FUNCTION public.ingest_inbound_message(
  p_workspace_id   UUID,
  p_from           TEXT,
  p_to             TEXT,
  p_contact_name   TEXT,
  p_type           public.message_type,
  p_body           TEXT,
  p_wamid          TEXT,
  p_sent_at        TIMESTAMPTZ,
  p_meta           JSONB
) RETURNS TABLE (is_new BOOLEAN, message_id UUID, conversation_id UUID, ai_enabled BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  v_contact UUID;
  v_conv    UUID;
  v_ai      BOOLEAN;
  v_msg     UUID;
  v_at      TIMESTAMPTZ := COALESCE(p_sent_at, NOW());
BEGIN
  INSERT INTO contacts (workspace_id, phone, name)
  VALUES (p_workspace_id, p_from, NULLIF(trim(p_contact_name), ''))
  ON CONFLICT (workspace_id, phone)
    DO UPDATE SET name = COALESCE(contacts.name, EXCLUDED.name)
  RETURNING id INTO v_contact;

  INSERT INTO conversations (workspace_id, contact_id, channel, business_phone)
  VALUES (p_workspace_id, v_contact, 'whatsapp', p_to)
  ON CONFLICT (workspace_id, contact_id, channel)
    DO UPDATE SET business_phone = COALESCE(EXCLUDED.business_phone, conversations.business_phone)
  RETURNING id, conversations.ai_enabled INTO v_conv, v_ai;

  INSERT INTO messages (workspace_id, conversation_id, direction, type, body, wamid, meta, created_at)
  VALUES (p_workspace_id, v_conv, 'in', p_type, p_body, p_wamid, COALESCE(p_meta, '{}'::jsonb), v_at)
  ON CONFLICT (workspace_id, wamid) WHERE wamid IS NOT NULL DO NOTHING
  RETURNING id INTO v_msg;

  IF v_msg IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, v_conv, v_ai;
    RETURN;
  END IF;

  UPDATE conversations
     SET last_message_at = GREATEST(COALESCE(last_message_at, v_at), v_at),
         last_message_preview = left(COALESCE(p_body, '[' || p_type::text || ']'), 200),
         unread_count = unread_count + 1,
         window_expires_at = v_at + INTERVAL '24 hours'
   WHERE id = v_conv;

  RETURN QUERY SELECT TRUE, v_msg, v_conv, v_ai;
END;
$$;
REVOKE ALL ON FUNCTION public.ingest_inbound_message(UUID, TEXT, TEXT, TEXT, public.message_type, TEXT, TEXT, TIMESTAMPTZ, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ingest_inbound_message(UUID, TEXT, TEXT, TEXT, public.message_type, TEXT, TEXT, TIMESTAMPTZ, JSONB) TO service_role;

-- Al insertar un outbound, actualiza la vista previa y la hora de la conversación.
CREATE FUNCTION public.touch_conversation_on_outbound()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.direction = 'out' THEN
    UPDATE conversations
       SET last_message_at = GREATEST(COALESCE(last_message_at, NEW.created_at), NEW.created_at),
           last_message_preview = left(COALESCE(NEW.body, '[' || NEW.type::text || ']'), 200)
     WHERE id = NEW.conversation_id;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.touch_conversation_on_outbound() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_messages_touch_conversation
  AFTER INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION public.touch_conversation_on_outbound();

-- ============================================================================
-- RLS (§3.10). El webhook usa service_role (bypassa RLS).
-- ============================================================================
ALTER TABLE public.contacts      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events        ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ws members read contacts" ON public.contacts FOR SELECT
  USING (workspace_id IN (SELECT public.auth_workspace_ids()));
CREATE POLICY "ws operators update contacts" ON public.contacts FOR UPDATE
  USING (workspace_id IN (SELECT public.auth_workspace_ids())
         AND public.auth_has_role(workspace_id, ARRAY['admin','manager','agent']::public.workspace_role[]))
  WITH CHECK (workspace_id IN (SELECT public.auth_workspace_ids()));

CREATE POLICY "ws members read conversations" ON public.conversations FOR SELECT
  USING (workspace_id IN (SELECT public.auth_workspace_ids()));
-- E1: admin/manager/agent operan (toggle IA, marcar leída). El gating fino llega en US-E8-4.
CREATE POLICY "ws operators update conversations" ON public.conversations FOR UPDATE
  USING (workspace_id IN (SELECT public.auth_workspace_ids())
         AND public.auth_has_role(workspace_id, ARRAY['admin','manager','agent']::public.workspace_role[]))
  WITH CHECK (workspace_id IN (SELECT public.auth_workspace_ids()));

CREATE POLICY "ws members read messages" ON public.messages FOR SELECT
  USING (workspace_id IN (SELECT public.auth_workspace_ids()));
CREATE POLICY "ws agents send messages" ON public.messages FOR INSERT
  WITH CHECK (workspace_id IN (SELECT public.auth_workspace_ids())
              AND direction = 'out'
              AND sender_user_id = auth.uid()
              AND public.auth_has_role(workspace_id, ARRAY['admin','manager','agent']::public.workspace_role[])
              AND conversation_id IN (SELECT c.id FROM public.conversations c WHERE c.workspace_id = messages.workspace_id));

CREATE POLICY "ws managers read events" ON public.events FOR SELECT
  USING (workspace_id IN (SELECT public.auth_workspace_ids())
         AND public.auth_has_role(workspace_id, ARRAY['admin','manager']::public.workspace_role[]));

-- Privilegios: anon no toca estas tablas; authenticated según RLS.
REVOKE ALL ON public.contacts, public.conversations, public.messages, public.events FROM anon;
REVOKE ALL ON public.contacts, public.conversations, public.messages, public.events FROM authenticated;
GRANT SELECT, UPDATE ON public.contacts      TO authenticated;
GRANT SELECT, UPDATE ON public.conversations TO authenticated;
GRANT SELECT, INSERT ON public.messages      TO authenticated;
GRANT SELECT         ON public.events        TO authenticated;

-- Realtime para el inbox en vivo
ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
ALTER PUBLICATION supabase_realtime ADD TABLE public.conversations;
ALTER TABLE public.messages      REPLICA IDENTITY FULL;
ALTER TABLE public.conversations REPLICA IDENTITY FULL;

COMMIT;
