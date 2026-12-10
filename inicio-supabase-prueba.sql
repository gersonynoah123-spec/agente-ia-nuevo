-- ============================================================================
-- Primera instalación del inicio de sesión de prueba (US-E1-1)
-- Combina supabase/migrations/0001_auth_workspace_access.sql y
-- supabase/seed.example.sql en una sola transacción.
--
-- Antes de ejecutarlo:
--   1) Crea tu usuario de prueba en Supabase › Authentication › Users
--      (Add user › Create new user, con "Auto Confirm User" marcado).
--   2) Reemplaza el correo de la línea marcada abajo por el de ese usuario.
--   3) Pega todo en Supabase › SQL Editor y pulsa Run.
--
-- Si ya existe cualquier tabla, tipo, función, disparador o política con los
-- mismos nombres, o si el usuario no existe, el script se detiene con un
-- mensaje claro y NO cambia nada (toda la transacción se deshace).
-- ============================================================================

BEGIN;

-- >>> ÚNICO DATO A CAMBIAR: el correo del usuario de prueba <<<
SELECT set_config('inicio.correo_prueba', 'gersonynoah123@gmail.com', true);

-- ============================================================================
-- 0) Comprobaciones previas: nada se modifica si alguna falla
-- ============================================================================
DO $$
DECLARE
  v_email      TEXT := lower(trim(current_setting('inicio.correo_prueba')));
  v_conflictos TEXT[] := ARRAY[]::TEXT[];
  r            RECORD;
BEGIN
  -- Correo reemplazado y usuario existente
  IF position('@' IN v_email) = 0 THEN
    RAISE EXCEPTION 'DETENIDO: reemplaza el correo de prueba al inicio del script por el de tu usuario.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = v_email) THEN
    RAISE EXCEPTION 'DETENIDO: no existe un usuario con el correo %. Créalo primero en Authentication › Users.', v_email;
  END IF;

  -- Tablas
  FOR r IN
    SELECT c.relname FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace
      AND c.relname IN ('workspaces', 'users', 'memberships', 'permissions')
  LOOP
    v_conflictos := v_conflictos || ('tabla/objeto public.' || r.relname);
  END LOOP;

  -- Tipo enum
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'workspace_role'
             AND typnamespace = 'public'::regnamespace) THEN
    v_conflictos := v_conflictos || 'tipo public.workspace_role'::TEXT;
  END IF;

  -- Funciones (cualquier firma)
  FOR r IN
    SELECT p.proname FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname IN ('update_updated_at', 'auth_workspace_ids',
                        'auth_has_role', 'handle_new_user')
  LOOP
    v_conflictos := v_conflictos || ('función public.' || r.proname);
  END LOOP;

  -- Disparadores (en auth.users y con los nombres que usa este script)
  FOR r IN
    SELECT t.tgname, t.tgrelid::regclass::TEXT AS tabla FROM pg_trigger t
    WHERE NOT t.tgisinternal
      AND t.tgname IN ('on_auth_user_created', 'trg_workspaces_updated_at',
                       'trg_users_updated_at', 'trg_memberships_updated_at')
  LOOP
    v_conflictos := v_conflictos || ('disparador ' || r.tgname || ' en ' || r.tabla);
  END LOOP;

  -- Políticas con los mismos nombres
  FOR r IN
    SELECT p.policyname, p.schemaname, p.tablename FROM pg_policies p
    WHERE p.policyname IN ('ws members read workspaces',
                           'user reads self and workspace peers',
                           'user updates own profile',
                           'read own memberships',
                           'read own permissions')
  LOOP
    v_conflictos := v_conflictos ||
      ('política "' || r.policyname || '" en ' || r.schemaname || '.' || r.tablename);
  END LOOP;

  IF array_length(v_conflictos, 1) > 0 THEN
    RAISE EXCEPTION 'DETENIDO sin cambiar nada. Ya existe: %',
      array_to_string(v_conflictos, '; ');
  END IF;
END $$;

-- ============================================================================
-- 1) Esquema de acceso (de 0001_auth_workspace_access.sql)
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid()

CREATE FUNCTION public.update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TYPE public.workspace_role AS ENUM ('admin', 'manager', 'agent', 'viewer');

-- workspaces: tenant raíz
CREATE TABLE public.workspaces (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL,
  slug        TEXT UNIQUE NOT NULL,
  logo_url    TEXT,
  settings    JSONB DEFAULT '{"timezone":"America/Mexico_City","language":"es"}'::jsonb NOT NULL,
  is_active   BOOLEAN DEFAULT TRUE NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at  TIMESTAMPTZ DEFAULT NOW() NOT NULL
);
CREATE INDEX idx_workspaces_slug ON public.workspaces(slug);

-- users: perfil ligado a auth.users de Supabase
CREATE TABLE public.users (
  id          UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name   TEXT NOT NULL,
  email       TEXT NOT NULL,
  avatar_url  TEXT,
  is_active   BOOLEAN DEFAULT TRUE NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at  TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- memberships: user ↔ workspace + rol (N:M)
CREATE TABLE public.memberships (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role          public.workspace_role NOT NULL DEFAULT 'agent',
  is_active     BOOLEAN DEFAULT TRUE NOT NULL,
  created_at    TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at    TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  UNIQUE (workspace_id, user_id)
);
CREATE INDEX idx_memberships_workspace ON public.memberships(workspace_id, is_active);
CREATE INDEX idx_memberships_user      ON public.memberships(user_id, is_active);

-- permissions: overrides finos opcionales sobre el rol
CREATE TABLE public.permissions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  capability    TEXT NOT NULL,
  granted       BOOLEAN DEFAULT TRUE NOT NULL,
  created_at    TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  UNIQUE (workspace_id, user_id, capability)
);
CREATE INDEX idx_permissions_lookup ON public.permissions(workspace_id, user_id);

-- updated_at triggers
CREATE TRIGGER trg_workspaces_updated_at
  BEFORE UPDATE ON public.workspaces FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
CREATE TRIGGER trg_memberships_updated_at
  BEFORE UPDATE ON public.memberships FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- Helpers de RLS multi-tenant (SECURITY DEFINER: sin recursión de RLS)
CREATE FUNCTION public.auth_workspace_ids()
RETURNS SETOF UUID
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.workspace_id
  FROM memberships m
  WHERE m.user_id = auth.uid() AND m.is_active = TRUE;
$$;

CREATE FUNCTION public.auth_has_role(p_workspace UUID, p_roles public.workspace_role[])
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM memberships m
    WHERE m.user_id = auth.uid()
      AND m.workspace_id = p_workspace
      AND m.is_active = TRUE
      AND m.role = ANY(p_roles)
  );
$$;

-- Perfil automático para usuarios que se creen DESPUÉS de este script
CREATE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.users (id, full_name, email)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    NEW.email
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Row Level Security
ALTER TABLE public.workspaces  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ws members read workspaces"
  ON public.workspaces FOR SELECT
  USING (id IN (SELECT public.auth_workspace_ids()));

CREATE POLICY "user reads self and workspace peers"
  ON public.users FOR SELECT
  USING (
    id = auth.uid()
    OR id IN (
      SELECT m.user_id FROM public.memberships m
      WHERE m.workspace_id IN (SELECT public.auth_workspace_ids())
    )
  );

CREATE POLICY "user updates own profile"
  ON public.users FOR UPDATE
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

CREATE POLICY "read own memberships"
  ON public.memberships FOR SELECT
  USING (
    user_id = auth.uid()
    OR (
      workspace_id IN (SELECT public.auth_workspace_ids())
      AND public.auth_has_role(workspace_id, ARRAY['admin','manager']::public.workspace_role[])
    )
  );

CREATE POLICY "read own permissions"
  ON public.permissions FOR SELECT
  USING (user_id = auth.uid());

-- Privilegios para los roles de la API (RLS sigue mandando encima)
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON public.workspaces, public.users, public.memberships, public.permissions TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_workspace_ids()                            TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_has_role(UUID, public.workspace_role[])    TO authenticated;

-- ============================================================================
-- 2) Datos de prueba (de seed.example.sql): perfil + Workspace Demo + admin
-- ============================================================================
DO $$
DECLARE
  v_email TEXT := lower(trim(current_setting('inicio.correo_prueba')));
  v_user  UUID;
  v_meta  JSONB;
  v_ws    UUID;
BEGIN
  SELECT id, raw_user_meta_data INTO v_user, v_meta
  FROM auth.users WHERE lower(email) = v_email;

  -- Perfil del usuario que ya existía (el disparador solo cubre usuarios nuevos)
  INSERT INTO public.users (id, full_name, email)
  VALUES (v_user, COALESCE(v_meta->>'full_name', split_part(v_email, '@', 1)), v_email);

  INSERT INTO public.workspaces (name, slug)
  VALUES ('Workspace Demo', 'demo')
  RETURNING id INTO v_ws;

  INSERT INTO public.memberships (workspace_id, user_id, role, is_active)
  VALUES (v_ws, v_user, 'admin', TRUE);

  RAISE NOTICE 'Listo: % es admin de Workspace Demo (%).', v_email, v_ws;
END $$;

COMMIT;

-- ============================================================================
-- 3) Resumen de verificación (tras confirmar los cambios) (debe mostrar 1 fila con todo en true / admin)
-- ============================================================================
SELECT
  u.email,
  w.name                                   AS workspace,
  m.role,
  (SELECT bool_and(c.relrowsecurity) FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace
      AND c.relname IN ('workspaces','users','memberships','permissions')) AS rls_activado,
  (SELECT count(*) FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('workspaces','users','memberships','permissions')) AS politicas,
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'on_auth_user_created'
          AND tgrelid = 'auth.users'::regclass)                          AS disparador_perfil
FROM public.memberships m
JOIN public.users u      ON u.id = m.user_id
JOIN public.workspaces w ON w.id = m.workspace_id;

