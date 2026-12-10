import "server-only";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";

export type AuthedUser = { id: string; email: string | null };

export type Membership = {
  workspaceId: string;
  role: string;
  name: string;
  slug: string;
};

/** Usuario autenticado a partir de los claims del JWT (verificado server-side). */
export async function getAuthedUser(): Promise<AuthedUser | null> {
  // getClaims() lee Date.now() para comprobar la caducidad del JWT. Con
  // partialPrefetching las cookies existen durante el prefetch, así que hay
  // que marcar antes la lectura como de cada petición (docs:
  // next-prerender-runtime-current-time).
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;
  return {
    id: String(claims.sub),
    email: typeof claims.email === "string" ? claims.email : null,
  };
}

/**
 * Workspaces activos del usuario vía sus memberships activas.
 * Si las tablas aún no existen (migración sin aplicar) devuelve [] en vez de
 * romper, de modo que la UI muestre "sin acceso a ningún workspace".
 */
export async function getMemberships(): Promise<Membership[]> {
  await connection(); // ver getAuthedUser()
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (!userId) return [];

  // Filtrar por user_id: la política RLS deja a admin/manager leer TODAS las
  // memberships de su workspace, así que sin este filtro saldrían repetidos.
  const { data, error } = await supabase
    .from("memberships")
    .select("workspace_id, role, is_active, workspaces(name, slug, is_active)")
    .eq("user_id", String(userId))
    .eq("is_active", true);

  if (error || !data) return [];

  const result: Membership[] = [];
  for (const row of data as Array<Record<string, unknown>>) {
    const rel = row.workspaces;
    const ws = (Array.isArray(rel) ? rel[0] : rel) as
      | { name: string; slug: string; is_active: boolean }
      | undefined;
    if (!ws || ws.is_active === false) continue;
    result.push({
      workspaceId: String(row.workspace_id),
      role: String(row.role),
      name: ws.name,
      slug: ws.slug,
    });
  }
  return result;
}
