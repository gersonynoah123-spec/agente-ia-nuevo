import { NextRequest } from "next/server";

// SIMULADOR LOCAL de OpenRouter (solo dev). Imita POST /chat/completions.
// Se activa apuntando OPENROUTER_API_BASE a http://localhost:3000/api/dev/openrouter.
// NUNCA debe responder en producción.

export async function POST(req: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    return new Response("not found", { status: 404 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    messages?: Array<{ role: string; content: string }>;
    model?: string;
  };
  const messages = body.messages ?? [];
  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  const q = (lastUser?.content ?? "").slice(0, 160);

  // Gancho de prueba: si el cliente escribe "FALLA", la IA responde con un
  // texto que el simulador de YCloud rechaza → sirve para probar fallo+reintento.
  const reply = /\bFALLA\b/i.test(lastUser?.content ?? "")
    ? "FAIL respuesta de prueba que YCloud rechazará"
    : q
    ? `Hola 👋 Recibí tu mensaje: "${q}". Soy el asistente de prueba; un asesor del equipo te confirmará en breve. (respuesta simulada)`
    : "Hola 👋 ¿En qué puedo ayudarte? (respuesta simulada)";

  return Response.json({
    id: `chatcmpl-sim-${Date.now()}`,
    object: "chat.completion",
    model: body.model ?? "sim/claude-sonnet-4.5",
    choices: [{ index: 0, message: { role: "assistant", content: reply }, finish_reason: "stop" }],
    usage: { prompt_tokens: messages.length * 20, completion_tokens: 32, total_tokens: messages.length * 20 + 32 },
  });
}
