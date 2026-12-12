"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { lookupMemberAction } from "@/app/entrenador/actions";
import { FormError } from "@/components/ui/FormError";

/** Search a member by member code (TNT decides whether the trainer may see them). */
export function MemberSearch() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      setError(null);
      const result = await lookupMemberAction(code);
      if (!result.ok) return setError(result.error);
      router.push(`/entrenador/socios/${encodeURIComponent(result.data.tntMemberId)}`);
    });
  };

  return (
    <form onSubmit={submit} className="card flex flex-col gap-2">
      <label htmlFor="member-code" className="label">
        Código de socio
      </label>
      <div className="flex gap-2">
        <input
          id="member-code"
          className="input h-12 uppercase"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Ej.: TNT1001"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={24}
        />
        <button type="submit" className="btn-primary h-12 px-4" disabled={pending || code.trim().length < 3} aria-label="Buscar socio">
          <Search className="size-5" />
        </button>
      </div>
      {error && <FormError>{error}</FormError>}
      <p className="text-xs text-faint">Solo verás socios de tus sedes. Cada consulta queda registrada.</p>
    </form>
  );
}
