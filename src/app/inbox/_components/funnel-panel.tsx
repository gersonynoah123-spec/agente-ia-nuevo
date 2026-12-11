"use client";

import { useState, useTransition } from "react";
import { registerSale, retryConversionAction, setStage } from "@/app/inbox/actions";
import { STAGE_LABEL, type Stage } from "@/lib/inbox/funnel";
import { LocalTime } from "./thread-client";

export type ConversionView = {
  id: string;
  eventName: "QualifiedLead" | "Purchase";
  value: number | null;
  currency: string;
  status: "pending" | "sent" | "failed" | "skipped";
  errorMessage: string | null;
  createdAt: string;
};


const EVENT_LABEL = { QualifiedLead: "Lead calificado", Purchase: "Venta" } as const;
const STATUS_LABEL = {
  pending: "Pendiente",
  sent: "Enviado a Meta",
  failed: "Falló",
  skipped: "No enviado (sin anuncio)",
} as const;

function newKey() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 14)}`;
}

/** Panel del embudo dentro del hilo: etapa, venta con monto y envíos a Meta. */
export function FunnelPanel({
  conversationId,
  stage,
  fromAd,
  dealValue,
  conversions,
  canOperate,
}: {
  conversationId: string;
  stage: Stage;
  fromAd: boolean;
  dealValue: number | null;
  conversions: ConversionView[];
  canOperate: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  // Una clave por venta: si se pulsa dos veces, Meta recibe un solo evento.
  const [saleKey, setSaleKey] = useState(newKey);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, onOk?: () => void) => {
    setError(null);
    startTransition(async () => {
      const res = await fn();
      if (!res.ok) setError(res.error ?? "No se pudo completar la acción.");
      else onOk?.();
    });
  };

  return (
    <section className="funnel-panel" aria-label="Embudo de ventas">
      <div className="funnel-row">
        <label className="caption" htmlFor={`stage-${conversationId}`}>
          Etapa
        </label>
        <select
          id={`stage-${conversationId}`}
          className="input funnel-select"
          value={stage}
          disabled={!canOperate || pending}
          onChange={(e) => {
            const next = e.target.value as Stage;
            if (next === "customer") return; // se marca con la venta
            run(() => setStage(conversationId, next));
          }}
        >
          {(Object.keys(STAGE_LABEL) as Stage[]).map((s) => (
            <option key={s} value={s} disabled={s === "customer" && stage !== "customer"}>
              {STAGE_LABEL[s]}
            </option>
          ))}
        </select>
        <span className={`funnel-ad ${fromAd ? "on" : ""}`} title="Si el contacto llegó desde un anuncio de WhatsApp">
          {fromAd ? "Llegó por anuncio" : "Sin anuncio"}
        </span>
        {dealValue ? <span className="caption">Venta: ${dealValue.toLocaleString("en-US")}</span> : null}
      </div>

      {canOperate ? (
        <form
          className="funnel-row"
          onSubmit={(e) => {
            e.preventDefault();
            const value = Number(amount.replace(",", "."));
            run(
              () => registerSale(conversationId, value, saleKey),
              () => {
                setAmount("");
                setSaleKey(newKey());
              },
            );
          }}
        >
          <label className="caption" htmlFor={`amount-${conversationId}`}>
            Registrar venta (USD)
          </label>
          <input
            id={`amount-${conversationId}`}
            className="input funnel-amount"
            inputMode="decimal"
            placeholder="0.00"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            disabled={pending}
          />
          <button type="submit" className="btn-primary funnel-btn" disabled={pending || !amount.trim()}>
            {pending ? "Guardando…" : "Marcar venta"}
          </button>
        </form>
      ) : null}

      {error ? (
        <p className="caption toggle-error" role="alert">
          {error}
        </p>
      ) : null}

      {conversions.length > 0 ? (
        <ul className="funnel-events">
          {conversions.map((c) => (
            <li key={c.id} className={`funnel-event st-${c.status}`}>
              <span>
                {EVENT_LABEL[c.eventName]}
                {c.value ? ` · $${c.value.toLocaleString("en-US")} ${c.currency}` : ""}
              </span>
              <span className="caption">
                {STATUS_LABEL[c.status]} · <LocalTime iso={c.createdAt} />
              </span>
              {c.status === "failed" ? (
                <>
                  <span className="caption">{c.errorMessage}</span>
                  {canOperate ? (
                    <button
                      type="button"
                      className="btn-secondary funnel-btn"
                      disabled={pending}
                      onClick={() => run(() => retryConversionAction(c.id))}
                    >
                      Reintentar envío
                    </button>
                  ) : null}
                </>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
