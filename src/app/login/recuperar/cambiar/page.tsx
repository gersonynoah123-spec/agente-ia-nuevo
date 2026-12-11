import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { RECOVERY_SESSION } from "../config";
import { RecoveryForm } from "../recovery-form";

async function AuthorizedPasswordForm() {
  const store = await cookies();
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const recoverySession = store.get(RECOVERY_SESSION)?.value;
  if (!recoverySession || data?.claims.session_id !== recoverySession) {
    redirect("/login/recuperar?invalid=1");
  }

  return <RecoveryForm change />;
}

export default function ChangePasswordPage() {
  return (
    <>
      <h1 className="display">Cambia tu contraseña</h1>
      <Suspense><AuthorizedPasswordForm /></Suspense>
    </>
  );
}
