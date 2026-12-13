"use client";

import { BadgeCheck, IdCard, QrCode, Unlink } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { unlinkTntAction } from "@/app/vincular/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { ListRow } from "@/components/ui/ListRow";
import { useToast } from "@/components/ui/Toast";
import { clearAccessPass } from "./accessStore";

/**
 * Perfil → "Gimnasio" rows (inside a `.list-group`): membership, access QR and "Desvincular"
 * when linked; the way to link otherwise. While the gym connection is disabled, a static
 * "Próximamente" row so members know the membership integration is coming.
 */
export function TntCard({
  state,
  memberCode,
  photoRow,
}: {
  state: "disabled" | "unlinked" | "linked";
  memberCode: string | null;
  /** Linked only: the member's own "Tu foto de socio" row, placed before "Desvincular". */
  photoRow?: ReactNode;
}) {
  const router = useRouter();
  const { show } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  if (state === "disabled") {
    return (
      <ListRow
        icon={IdCard}
        title="Membresía TNT"
        subtitle="La conexión con el gimnasio todavía no está activa"
        trailing={<span className="chip shrink-0">Próximamente</span>}
      />
    );
  }

  if (state === "unlinked") {
    return <ListRow href="/vincular" icon={IdCard} title="Vincular membresía TNT" subtitle="Tu plan, tu sede y tu QR de acceso en la app" chevron />;
  }

  const unlink = () =>
    startTransition(async () => {
      const result = await unlinkTntAction();
      if (!result.ok) return show({ variant: "error", title: result.error });
      clearAccessPass();
      setConfirming(false);
      show({ variant: "info", title: "Membresía desvinculada", description: "Tu QR de acceso se borró de este teléfono." });
      router.refresh();
    });

  return (
    <>
      <ListRow
        href="/membresia"
        icon={IdCard}
        title="Membresía"
        subtitle={memberCode ? <span className="num">{memberCode}</span> : undefined}
        trailing={
          <span className="chip-success shrink-0">
            <BadgeCheck className="size-3.5" aria-hidden="true" /> Vinculada
          </span>
        }
        chevron
      />
      <ListRow href="/acceso" icon={QrCode} title="Acceso QR" chevron />
      {photoRow}
      {/* The sheet lives inside this row so the list's dividers never touch it. */}
      <div>
        <ListRow onClick={() => setConfirming(true)} icon={Unlink} title={<span className="text-danger">Desvincular membresía</span>} />
        {confirming && (
          <BottomSheet
            title="¿Desvincular tu membresía?"
            subtitle="Dejarás de ver tu membresía y tu QR de acceso en la app. Tus entrenamientos no cambian y puedes volver a vincularla cuando quieras."
            onClose={() => setConfirming(false)}
          >
            <div className="flex flex-col gap-2 pt-1">
              <button type="button" className="btn-danger" disabled={pending} onClick={unlink}>
                <Unlink className="size-4" /> Desvincular
              </button>
              <button type="button" className="btn-neutral h-12" onClick={() => setConfirming(false)}>
                Mantener
              </button>
            </div>
          </BottomSheet>
        )}
      </div>
    </>
  );
}
