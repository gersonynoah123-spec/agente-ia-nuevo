-- ============================================================================
-- 0003 · Embudo de ventas + envío de conversiones a Meta (CAPI de mensajería)
-- Reemplaza la parte de GHL/Stape que reporta a Meta lo que pasa en el chat:
--   - Guarda en el contacto el clic del anuncio (ctwa_clid) que trae YCloud.
--   - Registra cada conversión (QualifiedLead / Purchase) y su envío a Meta,
--     con clave de dedupe: Meta NO deduplica eventos de mensajería.
-- Solo agrega objetos nuevos; no modifica ni borra datos existentes.
-- ============================================================================
BEGIN;

-- --- Atribución del anuncio en el contacto (último clic) ----------------------
ALTER TABLE public.contacts
  ADD COLUMN ctwa_clid      TEXT,
  ADD COLUMN ad_source_id   TEXT,
  ADD COLUMN ad_source_url  TEXT,
  ADD COLUMN ad_clicked_at  TIMESTAMPTZ,
  ADD COLUMN deal_value     NUMERIC(12,2);

-- --- Conversiones y su envío a Meta ---------------------------------------------
CREATE TABLE public.conversion_events (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id    UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  contact_id      UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE SET NULL,
  event_name      TEXT NOT NULL CHECK (event_name IN ('QualifiedLead', 'Purchase')),
  value           NUMERIC(12,2),
  currency        TEXT DEFAULT 'USD' NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  ctwa_clid       TEXT,
  dedupe_key      TEXT NOT NULL,
  status          TEXT DEFAULT 'pending' NOT NULL
                  CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  attempts        INT DEFAULT 0 NOT NULL,
  error_message   TEXT,
  meta_response   JSONB,
  event_time      TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  created_by      UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  sent_at         TIMESTAMPTZ,
  CONSTRAINT uq_conversion_dedupe UNIQUE (workspace_id, dedupe_key),
  CONSTRAINT chk_purchase_value CHECK (event_name <> 'Purchase' OR (value IS NOT NULL AND value > 0))
);
CREATE INDEX idx_conversion_contact ON public.conversion_events(contact_id, created_at DESC);
CREATE INDEX idx_conversion_status  ON public.conversion_events(workspace_id, status);

-- RLS: los miembros leen; se escribe solo desde el servidor (service_role),
-- después de comprobar el rol del usuario en la acción del servidor.
ALTER TABLE public.conversion_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "ws members read conversions" ON public.conversion_events FOR SELECT
  USING (workspace_id IN (SELECT public.auth_workspace_ids()));

REVOKE ALL ON public.conversion_events FROM anon, authenticated;
GRANT SELECT ON public.conversion_events TO authenticated;

COMMIT;
