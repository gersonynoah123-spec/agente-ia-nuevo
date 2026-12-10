"use client";

import { useOptimistic, useState, useTransition } from "react";
import { toggleAi } from "@/app/inbox/actions";

/** US-E1-7: toggle optimista; si falla, revierte y muestra el error. */
export function AiToggle({ conversationId, enabled }: { conversationId: string; enabled: boolean }) {
  const [optimistic, setOptimistic] = useOptimistic(enabled);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <div className="ai-toggle-wrap">
      <button
        type="button"
        role="switch"
        aria-checked={optimistic}
        className={`ai-toggle ${optimistic ? "on" : "off"}`}
        disabled={pending}
        onClick={() => {
          const next = !optimistic;
          setError(null);
          startTransition(async () => {
            setOptimistic(next);
            const res = await toggleAi(conversationId, next);
            if (!res.ok) setError(res.error);
          });
        }}
      >
        <span className="ai-toggle-knob" />
        {optimistic ? "IA activa" : "IA apagada"}
      </button>
      {error ? (
        <span className="caption toggle-error" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}
