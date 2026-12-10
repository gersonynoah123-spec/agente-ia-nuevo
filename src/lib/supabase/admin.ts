import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Cliente con la clave secreta (rol service_role): bypassa RLS.
// SOLO para el webhook y el runtime del servidor (ingreso de mensajes,
// estados de entrega, respuestas de la IA). Nunca en código de cliente.
export function createAdminClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  // Rechaza también el placeholder "sb_secret_..." de .env.example (len 13):
  // una clave real es mucho más larga. Así el fallo es claro (503) y no un
  // "Invalid API key" tardío que acaba en un 404 confuso.
  if (!url || !key || !key.startsWith("sb_secret_") || key.length < 20) {
    throw new Error("SUPABASE_SECRET_KEY no está configurada con una clave secreta real de Supabase.");
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
