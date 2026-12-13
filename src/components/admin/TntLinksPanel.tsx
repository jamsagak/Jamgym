"use client";

import { Search, Unlink } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { adminUnlinkTntAction, findLinkedAccountAction, type LinkedAccountView } from "@/app/perfil/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { useToast } from "@/components/ui/Toast";
import { formatDayLabel } from "@/domain/dates";

/**
 * "Socios vinculados" (admins): find an account by email or TNT member code and end its
 * TNT link for a support case (e.g. a wrong link). Asks for confirmation; every unlink is
 * recorded in the admin audit log. Members cannot unlink themselves.
 */
export function TntLinksPanel() {
  const router = useRouter();
  const { show } = useToast();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<LinkedAccountView | null | undefined>(undefined);
  const [confirm, setConfirm] = useState(false);
  const [pending, startTransition] = useTransition();

  const search = () =>
    startTransition(async () => {
      const result = await findLinkedAccountAction(query);
      if (!result.ok) {
        show({ variant: "error", title: result.error });
        return;
      }
      setFound(result.data);
    });

  const unlink = (account: LinkedAccountView) =>
    startTransition(async () => {
      const result = await adminUnlinkTntAction(account.userId);
      if (!result.ok) {
        show({ variant: "error", title: result.error });
        return;
      }
      show({ variant: "info", title: "Socio desvinculado", description: `${account.label} puede volver a vincular su membresía.` });
      setConfirm(false);
      setFound(undefined);
      setQuery("");
      router.refresh();
    });

  return (
    <section>
      <h3 className="t-label mb-3">Socios vinculados</h3>
      <div className="card flex flex-col gap-3">
        <p className="t-meta">
          Para casos de soporte, como una membresía vinculada por error. Busca la cuenta por email o código de socio. Queda registrado quién
          desvinculó y cuándo.
        </p>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim()) search();
          }}
        >
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setFound(undefined);
            }}
            placeholder="email o código de socio"
            className="input flex-1"
            aria-label="Email o código de socio"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
          <button type="submit" className="btn-secondary" disabled={pending || !query.trim()}>
            <Search className="size-4" aria-hidden="true" /> Buscar
          </button>
        </form>
        {found === null && <p className="t-meta">No hay ninguna membresía vinculada con ese dato.</p>}
        {found && (
          <div className="flex min-h-14 items-center gap-2 border-t border-hairline pt-3">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium text-ink">{found.label}</span>
              <span className="t-meta block truncate">
                {found.memberCode} · vinculado el {formatDayLabel(found.linkedOn, "short")}
                {found.email && found.email !== found.label && <> · {found.email}</>}
              </span>
            </span>
            <button type="button" className="btn-danger-quiet btn-sm" disabled={pending} onClick={() => setConfirm(true)}>
              <Unlink className="size-4" aria-hidden="true" /> Desvincular socio
            </button>
          </div>
        )}
      </div>

      {confirm && found && (
        <BottomSheet
          title={`¿Desvincular a ${found.label}?`}
          subtitle={`Su cuenta dejará de estar vinculada a la membresía ${found.memberCode}. Sus entrenos y datos se conservan, y podrá vincular la membresía correcta.`}
          onClose={() => setConfirm(false)}
          footer={
            <div className="flex gap-2">
              <button type="button" className="btn-neutral flex-1" onClick={() => setConfirm(false)}>
                Cancelar
              </button>
              <button type="button" className="btn-danger flex-1" disabled={pending} onClick={() => unlink(found)}>
                Desvincular
              </button>
            </div>
          }
        >
          <p className="t-meta pb-2">Hasta que vuelva a vincularse, la app le pedirá vincular su membresía para entrar.</p>
        </BottomSheet>
      )}
    </section>
  );
}
