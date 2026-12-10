"use client";

import { useRef, useState, useTransition } from "react";
import { sendReply } from "@/app/inbox/actions";

/** US-E1-8: Enter envía, Shift+Enter salta línea; se limpia tras enviar. */
export function Composer({ conversationId }: { conversationId: string }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const ref = useRef<HTMLTextAreaElement>(null);

  function submit() {
    const body = text.trim();
    if (!body || pending) {
      if (!body) setError("Escribe un mensaje antes de enviar.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await sendReply(conversationId, body);
      // Aun si el envío a WhatsApp falla, el mensaje quedó guardado en el
      // hilo (en rojo, con "Reintentar"), así que el cuadro se limpia.
      if (res.ok || !res.error.startsWith("No tienes permiso")) setText("");
      if (!res.ok) setError(res.error);
      ref.current?.focus();
    });
  }

  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {error ? (
        <p className="composer-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="composer-row">
        <textarea
          ref={ref}
          className="input composer-input"
          rows={1}
          placeholder="Escribe un mensaje…"
          aria-label="Mensaje"
          value={text}
          disabled={pending}
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <button type="submit" className="btn-primary composer-send" disabled={pending || !text.trim()}>
          {pending ? "Enviando…" : "Enviar"}
        </button>
      </div>
    </form>
  );
}
