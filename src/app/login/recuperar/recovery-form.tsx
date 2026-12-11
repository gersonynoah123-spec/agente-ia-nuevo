"use client";

import { useActionState } from "react";
import { changePassword, requestRecovery } from "./actions";

export function RecoveryForm({ change = false }: { change?: boolean }) {
  const [state, action, pending] = useActionState(change ? changePassword : requestRecovery, {});

  if (state.sent) {
    return <p role="status">Si existe una cuenta con ese correo, recibirás un enlace. Ábrelo en el mismo navegador donde lo solicitaste.</p>;
  }

  return (
    <form action={action} style={{ display: "grid", gap: 16 }}>
      {change ? (
        <>
          <div className="field">
            <label className="label" htmlFor="password">Contraseña nueva</label>
            <input className="input" id="password" name="password" type="password" autoComplete="new-password" minLength={8} required />
          </div>
          <div className="field">
            <label className="label" htmlFor="confirmation">Confirma la contraseña</label>
            <input className="input" id="confirmation" name="confirmation" type="password" autoComplete="new-password" minLength={8} required />
          </div>
        </>
      ) : (
        <div className="field">
          <label className="label" htmlFor="email">Correo electrónico</label>
          <input className="input" id="email" name="email" type="email" autoComplete="email" required />
        </div>
      )}
      {state.error && <p className="form-error" role="alert">{state.error}</p>}
      <button type="submit" className="btn-primary" disabled={pending}>
        {change ? (pending ? "Guardando…" : "Guardar contraseña") : (pending ? "Enviando…" : "Enviar correo de recuperación")}
      </button>
    </form>
  );
}
