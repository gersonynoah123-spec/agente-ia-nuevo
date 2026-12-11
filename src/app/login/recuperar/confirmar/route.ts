import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { RECOVERY_SESSION, recoveryOrigin } from "../config";

export async function GET(request: NextRequest) {
  const invalid = new URL("/login/recuperar?invalid=1", recoveryOrigin);
  const code = request.nextUrl.searchParams.get("code");
  if (!code) return NextResponse.redirect(invalid);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !("redirectType" in data) || data.redirectType !== "recovery") {
    return NextResponse.redirect(invalid);
  }

  const claims = await supabase.auth.getClaims();
  const sessionId = claims.data?.claims.session_id;
  if (!sessionId) return NextResponse.redirect(invalid);

  const response = NextResponse.redirect(new URL("/login/recuperar/cambiar", recoveryOrigin));
  response.cookies.set(RECOVERY_SESSION, sessionId, {
    httpOnly: true,
    secure: recoveryOrigin.startsWith("https:"),
    sameSite: "lax",
    path: "/",
    maxAge: 15 * 60,
  });
  return response;
}
