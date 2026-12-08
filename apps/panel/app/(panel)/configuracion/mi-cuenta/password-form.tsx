"use client";
import { useActionState } from "react";
import { passwordAction } from "../actions";

export function PasswordForm() {
  const [state, action, pending] = useActionState(passwordAction, {});
  return (
    <form action={action} className="space-y-3">
      <label className="block space-y-1"><span className="label">Contraseña actual</span><input name="current" type="password" className="input" autoComplete="current-password" required /></label>
      <label className="block space-y-1"><span className="label">Nueva contraseña</span><input name="next" type="password" className="input" autoComplete="new-password" minLength={10} required /></label>
      <label className="block space-y-1"><span className="label">Repetir nueva contraseña</span><input name="next2" type="password" className="input" autoComplete="new-password" minLength={10} required /></label>
      {state.message && <p role="status" className={`text-sm ${state.ok ? "" : "text-[var(--lvl-critical)]"}`}>{state.message}</p>}
      <button disabled={pending} className="btn-primary">{pending ? "Guardando…" : "Actualizar contraseña"}</button>
    </form>
  );
}
