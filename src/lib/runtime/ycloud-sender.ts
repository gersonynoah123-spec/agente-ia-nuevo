import "server-only";

// Salida YCloud (BLUEPRINT §4.6 / §5.A). Auth por header X-API-Key.
// La respuesta síncrona es "accepted"; el estado real llega por el webhook
// whatsapp.message.updated y se correlaciona por wamid.

export type SendResult =
  | { ok: true; wamid: string | null; providerStatus: string | null }
  | { ok: false; error: string };

export function ycloudConfigured(): boolean {
  return Boolean(process.env.YCLOUD_API_KEY);
}

export async function sendText(args: { from: string; to: string; body: string }): Promise<SendResult> {
  const apiKey = process.env.YCLOUD_API_KEY;
  if (!apiKey) return { ok: false, error: "YCloud no está configurado (falta YCLOUD_API_KEY)." };
  const base = (process.env.YCLOUD_API_BASE || "https://api.ycloud.com/v2").replace(/\/+$/, "");

  try {
    const res = await fetch(`${base}/whatsapp/messages`, {
      method: "POST",
      headers: { "X-API-Key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: args.from,
        to: args.to,
        type: "text",
        text: { body: args.body, preview_url: false },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const err = data.error as Record<string, unknown> | undefined;
      const msg = (err?.message as string) || (data.message as string) || `HTTP ${res.status}`;
      return { ok: false, error: `YCloud rechazó el envío: ${msg}` };
    }
    return {
      ok: true,
      wamid: typeof data.wamid === "string" ? data.wamid : null,
      providerStatus: typeof data.status === "string" ? data.status : null,
    };
  } catch (e) {
    return { ok: false, error: `No se pudo contactar a YCloud: ${(e as Error).message}` };
  }
}
