"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type LoginState = { error?: string };

export async function signIn(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { error: "Ingresa tu email y tu contraseña." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    const msg = error.message?.toLowerCase() ?? "";
    if (msg.includes("invalid") || msg.includes("credentials")) {
      return { error: "Email o contraseña incorrectos." };
    }
    if (msg.includes("confirm")) {
      return { error: "Tu email aún no está confirmado. Revisa tu bandeja." };
    }
    return { error: "No pudimos iniciar sesión. Intenta nuevamente." };
  }

  // Éxito → el router de entrada decide inbox o selector de workspace.
  redirect("/");
}
