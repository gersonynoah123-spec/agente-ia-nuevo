-- ============================================================================
-- 0001 · Acceso: tenencia + usuarios + permisos + RLS
-- Alcance: SOLO lo que necesita US-E1-1 (login y acceso al workspace).
-- Fuente: BLUEPRINT-agente-whatsapp.md §3.2 y §3.3.
-- Seguro de re-ejecutar (idempotente).
-- Aplícalo en Supabase › SQL Editor (pega todo y Run).
-- ============================================================================

-- --- Extensiones --------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid()

-- --- updated_at trigger genérico ---------------------------------------------
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- --- Enum de roles ------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'workspace_role') THEN
    CREATE TYPE workspace_role AS ENUM ('admin', 'manager', 'agent', 'viewer');
  END IF;
END $$;

-- ============================================================================
-- Tablas (§3.3)
-- ============================================================================

-- workspaces: tenant raíz
CREATE TABLE IF NOT EXISTS workspaces (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL,
  slug        TEXT UNIQUE NOT NULL,
  logo_url    TEXT,
  settings    JSONB DEFAULT '{"timezone":"America/Mexico_City","language":"es"}'::jsonb NOT NULL,
  is_active   BOOLEAN DEFAULT TRUE NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at  TIMESTAMPTZ DEFAULT NOW() NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_workspaces_slug ON workspaces(slug);

-- users: perfil ligado a auth.users de Supabase
CREATE TABLE IF NOT EXISTS users (
  id          UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name   TEXT NOT NULL,
  email       TEXT NOT NULL,
  avatar_url  TEXT,
  is_active   BOOLEAN DEFAULT TRUE NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at  TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- memberships: user ↔ workspace + rol (N:M)
CREATE TABLE IF NOT EXISTS memberships (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role          workspace_role NOT NULL DEFAULT 'agent',
  is_active     BOOLEAN DEFAULT TRUE NOT NULL,
  created_at    TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at    TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  UNIQUE (workspace_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_memberships_workspace ON memberships(workspace_id, is_active);
CREATE INDEX IF NOT EXISTS idx_memberships_user      ON memberships(user_id, is_active);

-- permissions: overrides finos opcionales sobre el rol
CREATE TABLE IF NOT EXISTS permissions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  capability    TEXT NOT NULL,
  granted       BOOLEAN DEFAULT TRUE NOT NULL,
  created_at    TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  UNIQUE (workspace_id, user_id, capability)
);
CREATE INDEX IF NOT EXISTS idx_permissions_lookup ON permissions(workspace_id, user_id);

-- updated_at triggers
DROP TRIGGER IF EXISTS trg_workspaces_updated_at ON workspaces;
CREATE TRIGGER trg_workspaces_updated_at
  BEFORE UPDATE ON workspaces FOR EACH ROW EXECUTE FUNCTION update_updated_at();
DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION update_updated_at();
DROP TRIGGER IF EXISTS trg_memberships_updated_at ON memberships;
CREATE TRIGGER trg_memberships_updated_at
  BEFORE UPDATE ON memberships FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ============================================================================
-- Helpers de RLS multi-tenant (§3.2)
-- SECURITY DEFINER: corren como owner y NO disparan RLS → sin recursión.
-- ============================================================================
CREATE OR REPLACE FUNCTION auth_workspace_ids()
RETURNS SETOF UUID
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.workspace_id
  FROM memberships m
  WHERE m.user_id = auth.uid() AND m.is_active = TRUE;
$$;

CREATE OR REPLACE FUNCTION auth_has_role(p_workspace UUID, p_roles workspace_role[])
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

-- ============================================================================
-- Perfil automático: al crear un usuario en Auth, se crea su fila en users
-- ============================================================================
CREATE OR REPLACE FUNCTION handle_new_user()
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

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION handle_new_user();

-- ============================================================================
-- Row Level Security
-- ============================================================================
ALTER TABLE workspaces  ENABLE ROW LEVEL SECURITY;
ALTER TABLE users       ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE permissions ENABLE ROW LEVEL SECURITY;

-- workspaces: el usuario ve los suyos
DROP POLICY IF EXISTS "ws members read workspaces" ON workspaces;
CREATE POLICY "ws members read workspaces"
  ON workspaces FOR SELECT
  USING (id IN (SELECT auth_workspace_ids()));

-- users: el usuario lee su propio perfil y el de sus compañeros de workspace
DROP POLICY IF EXISTS "user reads self and workspace peers" ON users;
CREATE POLICY "user reads self and workspace peers"
  ON users FOR SELECT
  USING (
    id = auth.uid()
    OR id IN (
      SELECT m.user_id FROM memberships m
      WHERE m.workspace_id IN (SELECT auth_workspace_ids())
    )
  );
DROP POLICY IF EXISTS "user updates own profile" ON users;
CREATE POLICY "user updates own profile"
  ON users FOR UPDATE
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- memberships: el usuario lee las suyas; admin/manager ven las de su workspace
DROP POLICY IF EXISTS "read own memberships" ON memberships;
CREATE POLICY "read own memberships"
  ON memberships FOR SELECT
  USING (
    user_id = auth.uid()
    OR (
      workspace_id IN (SELECT auth_workspace_ids())
      AND auth_has_role(workspace_id, ARRAY['admin','manager']::workspace_role[])
    )
  );

-- permissions: el usuario lee las suyas
DROP POLICY IF EXISTS "read own permissions" ON permissions;
CREATE POLICY "read own permissions"
  ON permissions FOR SELECT
  USING (user_id = auth.uid());

-- ============================================================================
-- Privilegios para los roles de la API (RLS sigue mandando encima)
-- ============================================================================
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON workspaces, users, memberships, permissions TO authenticated;
GRANT EXECUTE ON FUNCTION auth_workspace_ids()                       TO authenticated;
GRANT EXECUTE ON FUNCTION auth_has_role(UUID, workspace_role[])       TO authenticated;

-- Fin 0001.
