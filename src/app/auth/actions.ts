"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ACTIVE_WORKSPACE_COOKIE } from "@/lib/auth/constants";

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  const store = await cookies();
  store.delete(ACTIVE_WORKSPACE_COOKIE);
  redirect("/login");
}

export async function selectWorkspace(formData: FormData) {
  const id = String(formData.get("workspace_id") ?? "");
  if (id) {
    const store = await cookies();
    store.set(ACTIVE_WORKSPACE_COOKIE, id, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
  }
  redirect("/inbox");
}
