"use client";

import { BadgeCheck, IdCard, QrCode } from "lucide-react";
import { ListRow } from "@/components/ui/ListRow";

/**
 * Perfil → "Gimnasio" rows (inside a `.list-group`): membership and access QR when linked
 * (there is no self-service unlink: only TNT members use the app); the way to link otherwise. While the gym connection is disabled, a static
 * "Próximamente" row so members know the membership integration is coming.
 */
export function TntCard({
  state,
  memberCode,
}: {
  state: "disabled" | "unlinked" | "linked";
  memberCode: string | null;
}) {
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
    </>
  );
}
