-- ============================================================================
-- Datos de prueba del inbox (Epic 1) para el workspace con slug 'demo'.
-- Contactos ficticios (+1555…). Todo lo creado lleva meta.seed = true.
-- Re-ejecutable: no duplica contactos, conversaciones ni mensajes.
-- ============================================================================
BEGIN;
DO $$
DECLARE
  v_ws   UUID;
  v_c    UUID;
  v_conv UUID;
  r      RECORD;
BEGIN
  SELECT id INTO v_ws FROM public.workspaces WHERE slug = 'demo';
  IF v_ws IS NULL THEN
    RAISE EXCEPTION 'No existe el workspace demo.';
  END IF;

  FOR r IN SELECT * FROM (VALUES
    ('+15555550101', 'María López',  TRUE,  'ai_active'::public.conversation_state),
    ('+15555550102', 'Carlos Pérez', FALSE, 'human_active'::public.conversation_state),
    ('+15555550103', NULL,           TRUE,  'ai_active'::public.conversation_state)
  ) AS t(phone, name, ai, st)
  LOOP
    INSERT INTO public.contacts (workspace_id, phone, name, source)
    VALUES (v_ws, r.phone, r.name, 'seed')
    ON CONFLICT (workspace_id, phone) DO UPDATE SET name = COALESCE(public.contacts.name, EXCLUDED.name)
    RETURNING id INTO v_c;

    INSERT INTO public.conversations (workspace_id, contact_id, ai_enabled, state, business_phone)
    VALUES (v_ws, v_c, r.ai, r.st, '+15555550100')
    ON CONFLICT (workspace_id, contact_id, channel) DO NOTHING;
    SELECT id INTO v_conv FROM public.conversations WHERE workspace_id = v_ws AND contact_id = v_c;

    IF NOT EXISTS (SELECT 1 FROM public.messages WHERE conversation_id = v_conv) THEN
      IF r.phone = '+15555550101' THEN
        INSERT INTO public.messages (workspace_id, conversation_id, direction, type, body, wamid, status, meta, created_at) VALUES
          (v_ws, v_conv, 'in',  'text', 'Hola, tengo una colección médica en mi reporte. ¿Me pueden ayudar?', 'seed.wamid.0101.1', NULL,   '{"seed":true}', NOW() - INTERVAL '50 minutes'),
          (v_ws, v_conv, 'out', 'text', '¡Hola María! Claro que sí. ¿La colección es de menos de 500 dólares?', 'seed.wamid.0101.2', 'read', '{"seed":true,"sender":"ai"}', NOW() - INTERVAL '49 minutes'),
          (v_ws, v_conv, 'in',  'text', 'Sí, son como 320 dólares de una sala de emergencias.', 'seed.wamid.0101.3', NULL,   '{"seed":true}', NOW() - INTERVAL '12 minutes');
        UPDATE public.conversations SET unread_count = 1, window_expires_at = NOW() + INTERVAL '23 hours' WHERE id = v_conv;
      ELSIF r.phone = '+15555550102' THEN
        INSERT INTO public.messages (workspace_id, conversation_id, direction, type, body, wamid, status, meta, created_at) VALUES
          (v_ws, v_conv, 'in',  'text', 'Buenas tardes, quiero hablar con una persona.', 'seed.wamid.0102.1', NULL,        '{"seed":true}', NOW() - INTERVAL '3 hours'),
          (v_ws, v_conv, 'out', 'text', 'Con gusto, Carlos. Soy del equipo, ¿en qué te ayudo?', 'seed.wamid.0102.2', 'delivered', '{"seed":true,"sender":"human"}', NOW() - INTERVAL '2 hours 55 minutes');
        UPDATE public.conversations SET window_expires_at = NOW() + INTERVAL '21 hours' WHERE id = v_conv;
      ELSE
        INSERT INTO public.messages (workspace_id, conversation_id, direction, type, body, wamid, status, meta, created_at) VALUES
          (v_ws, v_conv, 'in',  'text', '¿Cuánto cuesta el servicio?', 'seed.wamid.0103.1', NULL, '{"seed":true}', NOW() - INTERVAL '1 day 2 hours');
      END IF;
    END IF;

    -- Última actividad y vista previa a partir del último mensaje
    UPDATE public.conversations c
       SET last_message_at = m.created_at,
           last_message_preview = left(m.body, 200)
      FROM (SELECT created_at, body FROM public.messages
             WHERE conversation_id = v_conv ORDER BY created_at DESC LIMIT 1) m
     WHERE c.id = v_conv;
  END LOOP;
END $$;
COMMIT;
