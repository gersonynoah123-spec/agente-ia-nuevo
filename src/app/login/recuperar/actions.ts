"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { RECOVERY_SESSION, recoveryOrigin } from "./config";

export type RecoveryState = { error?: string; sent?: boolean };

export async function requestRecovery(
  _state: RecoveryState,
  form: FormData,
): Promise<RecoveryState> {
  const email = String(form.get("email") ?? "").trim();
  if (!email) return { error: "Ingresa tu correo electrónico." };

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: new URL("/login/recuperar/confirmar", recoveryOrigin).href,
  });
  if (error && error.code !== "user_not_found") {
    return { error: "No pudimos enviar el correo de recuperación. Intenta de nuevo más tarde." };
  }
  return { sent: true };
}

export async function changePassword(
  _state: RecoveryState,
  form: FormData,
): Promise<RecoveryState> {
  const store = await cookies();
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const recoverySession = store.get(RECOVERY_SESSION)?.value;
  if (!recoverySession || data?.claims.session_id !== recoverySession) {
    return { error: "El enlace ya no es válido. Solicita otro correo de recuperación." };
  }

  const password = String(form.get("password") ?? "");
  if (password.length < 8) return { error: "Usa al menos 8 caracteres." };
  if (password !== form.get("confirmation")) {
    return { error: "Las contraseñas no coinciden." };
  }

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    return {
      error: error.code === "same_password"
        ? "Elige una contraseña distinta de la anterior."
        : "No pudimos guardar esa contraseña. Intenta con otra.",
    };
  }

  store.delete(RECOVERY_SESSION);
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login?passwordChanged=1");
}
