import { NextRequest } from "next/server";

// SIMULADOR LOCAL de YCloud (solo dev). Imita POST /whatsapp/messages.
// Se activa apuntando YCLOUD_API_BASE a http://localhost:3000/api/dev/ycloud.
// Devuelve "accepted" con un wamid simulado (el estado real, en producción,
// llegaría por el webhook whatsapp.message.updated). NUNCA en producción.

export async function POST(req: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    return new Response("not found", { status: 404 });
  }

  const body = (await req.json().catch(() => ({}))) as { to?: string; text?: { body?: string } };
  // Simula un rechazo si el texto empieza con "FAIL" (para probar fallo + reintento).
  if ((body.text?.body ?? "").startsWith("FAIL")) {
    return Response.json({ error: { message: "Número de prueba rechazado (simulado)." } }, { status: 400 });
  }

  const wamid = `wamid.SIM${Date.now()}${Math.floor(Math.random() * 1000)}`;
  return Response.json({ id: wamid, wamid, status: "accepted", to: body.to ?? null });
}
