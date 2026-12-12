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
    <form onSubmit={submit} className="sticky top-0 z-10 -mx-4 -mt-2 flex flex-col gap-2 bg-canvas/85 px-4 pt-2 pb-3 backdrop-blur-xl">
      <label htmlFor="member-code" className="label">
        Código de socio
      </label>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-dim" aria-hidden="true" />
          <input
            id="member-code"
            className="input num pl-11 uppercase placeholder:font-sans placeholder:normal-case"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Ej.: TNT1001"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={24}
          />
        </div>
        <button
          type="submit"
          className="btn-primary w-12 shrink-0 px-0"
          disabled={pending || code.trim().length < 3}
          aria-label="Buscar socio"
        >
          <Search className="size-5" aria-hidden="true" />
        </button>
      </div>
      {error && <FormError>{error}</FormError>}
      <p className="t-meta text-xs">Solo verás socios de tus sedes. Cada consulta queda registrada.</p>
    </form>
  );
}
