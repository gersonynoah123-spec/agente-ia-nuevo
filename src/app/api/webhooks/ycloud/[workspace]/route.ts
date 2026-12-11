import { after, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseYCloudWebhook, verifyYCloudSignature } from "@/lib/runtime/ycloud-webhook";
import { saveAdReferral } from "@/lib/runtime/conversions";
import { applyStatusUpdate, logEvent } from "@/lib/runtime/outbound";
import { replyWithAi } from "@/lib/runtime/ai-reply";

// US-E1-2 / US-E1-3: webhook de YCloud por workspace (BLUEPRINT §4.1).
// Regla de oro: con firma válida se responde 200 aunque falle lo posterior,
// para que YCloud no reintente en bucle; el error queda en `events`.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ok = () => Response.json({ ok: true });

export async function POST(req: NextRequest, ctx: RouteContext<"/api/webhooks/ycloud/[workspace]">) {
  const { workspace } = await ctx.params;
  const rawBody = await req.text(); // raw body ANTES de parsear (firma)

  const secret = process.env.YCLOUD_WEBHOOK_SECRET;
  if (!secret) {
    console.error("[ycloud] YCLOUD_WEBHOOK_SECRET no configurado");
    return new Response("webhook not configured", { status: 503 });
  }
  const sig = verifyYCloudSignature({
    rawBody,
    signatureHeader: req.headers.get("ycloud-signature"),
    secret,
  });
  if (!sig.ok) return new Response("invalid signature", { status: 401 });

  if (!UUID_RE.test(workspace)) return new Response("unknown workspace", { status: 404 });

  let admin;
  try {
    admin = createAdminClient();
  } catch (e) {
    console.error("[ycloud]", (e as Error).message);
    return new Response("server not configured", { status: 503 });
  }

  const { data: ws } = await admin.from("workspaces").select("id, is_active").eq("id", workspace).maybeSingle();
  if (!ws || !ws.is_active) return new Response("unknown workspace", { status: 404 });

  try {
    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      await logEvent(admin, { workspaceId: workspace, type: "webhook", level: "warn", payload: { reason: "invalid_json" } });
      return ok();
    }

    const parsed = parseYCloudWebhook(payload);

    if (parsed.kind === "invalid") {
      await logEvent(admin, { workspaceId: workspace, type: "webhook", level: "warn", payload: { reason: parsed.reason } });
      return ok();
    }
    if (parsed.kind === "ignored") return ok();
    if (parsed.kind === "status") {
      await applyStatusUpdate(admin, workspace, parsed);
      return ok();
    }

    const m = parsed.message;
    const { data, error } = await admin.rpc("ingest_inbound_message", {
      p_workspace_id: workspace,
      p_from: m.from,
      p_to: m.to,
      p_contact_name: m.contactName,
      p_type: m.type,
      p_body: m.text,
      p_wamid: m.wamid,
      p_sent_at: m.sentAt,
      p_meta: { media: m.media, raw: payload },
    });
    if (error) {
      await logEvent(admin, { workspaceId: workspace, type: "ingest_error", level: "error", payload: { error: error.message } });
      return ok();
    }

    const row = (Array.isArray(data) ? data[0] : data) as
      | { is_new: boolean; conversation_id: string; ai_enabled: boolean }
      | undefined;

    // Clic de anuncio: se guarda en el contacto para atribuir las conversiones
    // a Meta. Un fallo aquí no debe frenar la respuesta de la IA.
    if (row?.is_new && m.referral) {
      await saveAdReferral(admin, workspace, row.conversation_id, m.referral, m.sentAt).catch((e) =>
        logEvent(admin, {
          workspaceId: workspace,
          type: "webhook",
          level: "warn",
          payload: { reason: "referral_save_failed", error: (e as Error).message },
        }),
      );
    }

    // Duplicado (mismo wamid) o IA apagada: solo se persiste el inbound.
    if (row?.is_new && row.ai_enabled && m.type === "text" && m.text) {
      const conversationId = row.conversation_id;
      after(async () => {
        try {
          await replyWithAi(createAdminClient(), { workspaceId: workspace, conversationId });
        } catch (e) {
          console.error("[ai-reply]", (e as Error).message);
        }
      });
    }
    return ok();
  } catch (e) {
    await logEvent(admin, {
      workspaceId: workspace,
      type: "webhook",
      level: "error",
      payload: { error: (e as Error).message },
    });
    return ok();
  }
}
