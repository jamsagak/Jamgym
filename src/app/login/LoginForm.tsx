"use client";

import { useActionState } from "react";
import { devLogin, passwordLogin, type LoginState } from "./actions";

export function PasswordLoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(passwordLogin, { error: null });
  return (
    <form action={action} className="card flex w-full max-w-sm flex-col gap-3">
      <input type="hidden" name="next" value={next} />
      <label className="label" htmlFor="password">
        Contraseña
      </label>
      <input id="password" name="password" type="password" required autoFocus className="input" />
      {state.error && <p className="text-sm text-red-400">{state.error}</p>}
      <button type="submit" disabled={pending} className="btn-primary">
        {pending ? "Entrando…" : "Entrar"}
      </button>
    </form>
  );
}

/** Local development only (see isDevLoginEnabled). */
export function DevLoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(devLogin, { error: null });
  return (
    <form action={action} className="card flex w-full max-w-sm flex-col gap-3 border-dashed">
      <p className="text-sm text-zinc-400">Desarrollo: entra como un usuario de prueba (se crea si no existe).</p>
      <label className="label" htmlFor="email">
        Email de prueba
      </label>
      <input id="email" name="email" type="email" required className="input" placeholder="amigo@example.com" />
      {state.error && <p className="text-sm text-red-400">{state.error}</p>}
      <button type="submit" disabled={pending} className="btn-secondary">
        {pending ? "Entrando…" : "Entrar como usuario de prueba"}
      </button>
    </form>
  );
}
