"use client";

import { useActionState } from "react";
import { login, type LoginState } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, { error: null });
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
