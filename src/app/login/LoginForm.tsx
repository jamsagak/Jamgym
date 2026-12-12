"use client";

import { useActionState } from "react";
import { FormError } from "@/components/ui/FormError";
import { devLogin, passwordLogin, type LoginState } from "./actions";

export function PasswordLoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(passwordLogin, { error: null });
  return (
    <form action={action} className="flex w-full flex-col gap-3">
      <input type="hidden" name="next" value={next} />
      <label className="label" htmlFor="password">
        Contraseña
      </label>
      <input id="password" name="password" type="password" required autoFocus className="input" />
      {state.error && <FormError>{state.error}</FormError>}
      <button type="submit" disabled={pending} className="btn-primary btn-lg mt-1 w-full">
        {pending ? "Entrando…" : "Entrar"}
      </button>
    </form>
  );
}

/** Local development only (see isDevLoginEnabled). */
export function DevLoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(devLogin, { error: null });
  return (
    <form action={action} className="card-quiet flex w-full flex-col gap-3 border border-dashed border-line-strong">
      <p className="t-meta">Desarrollo: entra como un usuario de prueba (se crea si no existe).</p>
      <label className="label" htmlFor="email">
        Email de prueba
      </label>
      <input id="email" name="email" type="email" required className="input" placeholder="amigo@example.com" />
      {state.error && <FormError>{state.error}</FormError>}
      <button type="submit" disabled={pending} className="btn-secondary h-auto min-h-12 w-full py-2 text-center">
        {pending ? "Entrando…" : "Entrar como usuario de prueba"}
      </button>
    </form>
  );
}
