"use client";

import { useEffect, useRef, useTransition } from "react";
import { markRead, retryMessage } from "@/app/inbox/actions";

/** Marca leída la conversación al abrirla y cuando llegan mensajes nuevos. */
export function MarkRead({ conversationId, unread }: { conversationId: string; unread: number }) {
  useEffect(() => {
    if (unread > 0) void markRead(conversationId);
  }, [conversationId, unread]);
  return null;
}

/** Auto-scroll al último mensaje cuando cambia la cantidad de mensajes. */
export function ScrollToEnd({ count }: { count: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "end" });
  }, [count]);
  return <div ref={ref} />;
}

/** Hora del mensaje en la zona horaria del navegador. */
export function LocalTime({ iso }: { iso: string }) {
  const d = new Date(iso);
  return (
    <time dateTime={iso} suppressHydrationWarning>
      {d.toLocaleString("es", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
    </time>
  );
}

export function RetryButton({ messageId }: { messageId: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      className="retry-btn"
      disabled={pending}
      onClick={() => startTransition(async () => void (await retryMessage(messageId)))}
    >
      {pending ? "Reintentando…" : "Reintentar"}
    </button>
  );
}
