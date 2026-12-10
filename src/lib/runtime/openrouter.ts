import "server-only";

// Agent runtime mínimo del Epic 1 (BLUEPRINT §4.4 / §5.B): una llamada de chat
// completions sin tools. Prompt jerárquico, tools y setter llegan en E6/E7.

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export type CompletionResult =
  | { ok: true; text: string; model: string | null; usage: Record<string, unknown> | null; latencyMs: number }
  | { ok: false; error: string; status?: number; latencyMs: number };

export function openRouterConfigured(): boolean {
  return Boolean(process.env.OPENROUTER_API_KEY);
}

export async function chatCompletion(messages: ChatMessage[]): Promise<CompletionResult> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  const started = Date.now();
  if (!apiKey) return { ok: false, error: "OpenRouter no está configurado.", latencyMs: 0 };

  const base = (process.env.OPENROUTER_API_BASE || "https://openrouter.ai/api/v1").replace(/\/+$/, "");
  const model = process.env.OPENROUTER_MODEL || "anthropic/claude-sonnet-4.5";
  const fallbacks = (process.env.OPENROUTER_FALLBACK_MODELS || "openai/gpt-4.1")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "X-Title": "Inbox WhatsApp",
      },
      body: JSON.stringify({
        model,
        models: [model, ...fallbacks],
        route: "fallback",
        messages,
        temperature: 0.3,
        max_tokens: 600,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const latencyMs = Date.now() - started;
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const err = data.error as Record<string, unknown> | undefined;
      return {
        ok: false,
        status: res.status,
        error: (err?.message as string) || `HTTP ${res.status}`,
        latencyMs,
      };
    }
    const choices = data.choices as Array<{ message?: { content?: unknown } }> | undefined;
    const content = choices?.[0]?.message?.content;
    const text = typeof content === "string" ? content.trim() : "";
    if (!text) return { ok: false, error: "Respuesta vacía del modelo.", latencyMs };
    return {
      ok: true,
      text,
      model: typeof data.model === "string" ? data.model : null,
      usage: (data.usage as Record<string, unknown>) ?? null,
      latencyMs,
    };
  } catch (e) {
    return { ok: false, error: (e as Error).message, latencyMs: Date.now() - started };
  }
}
