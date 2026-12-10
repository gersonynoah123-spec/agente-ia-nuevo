-- ============================================================================
-- Seed de prueba para US-E1-1.
-- Crea un workspace demo y te lo asigna como admin.
-- Requisito previo: haber creado tu usuario en Supabase › Authentication › Users
-- y haber corrido antes migrations/0001_auth_workspace_access.sql.
--
-- 1) Cambia el email de abajo por el de tu usuario de prueba.
-- 2) Pega todo en Supabase › SQL Editor y pulsa Run.
-- ============================================================================
DO $$
DECLARE
  v_email TEXT := 'tu-correo@ejemplo.com';   -- <-- CAMBIA ESTO
  v_user  UUID;
  v_ws    UUID;
BEGIN
  SELECT id INTO v_user FROM auth.users WHERE email = v_email;
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'No hay un usuario con email %. Créalo en Authentication > Users primero.', v_email;
  END IF;

  -- Perfil (por si el trigger no corrió para un usuario ya existente)
  INSERT INTO users (id, full_name, email)
  VALUES (v_user, split_part(v_email, '@', 1), v_email)
  ON CONFLICT (id) DO NOTHING;

  -- Workspace demo
  INSERT INTO workspaces (name, slug)
  VALUES ('Workspace Demo', 'demo')
  ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
  RETURNING id INTO v_ws;

  -- Membresía como admin
  INSERT INTO memberships (workspace_id, user_id, role, is_active)
  VALUES (v_ws, v_user, 'admin', TRUE)
  ON CONFLICT (workspace_id, user_id)
  DO UPDATE SET role = 'admin', is_active = TRUE;

  RAISE NOTICE 'Listo: % es admin del workspace demo (%).', v_email, v_ws;
END $$;

-- ¿Quieres probar el SELECTOR de workspaces? Descomenta para un segundo workspace:
-- DO $$
-- DECLARE v_user UUID; v_ws2 UUID;
-- BEGIN
--   SELECT id INTO v_user FROM auth.users WHERE email = 'tu-correo@ejemplo.com';
--   INSERT INTO workspaces (name, slug) VALUES ('Segundo Workspace', 'segundo')
--     ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id INTO v_ws2;
--   INSERT INTO memberships (workspace_id, user_id, role, is_active)
--     VALUES (v_ws2, v_user, 'manager', TRUE)
--     ON CONFLICT (workspace_id, user_id) DO UPDATE SET is_active = TRUE;
-- END $$;
