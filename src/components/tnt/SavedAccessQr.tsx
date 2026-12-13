"use client";

import { WifiOff } from "lucide-react";
import { useSyncExternalStore } from "react";
import { readAccessPassSnapshot } from "./accessStore";

const noopSubscribe = () => () => {};

/**
 * The access QR saved on this device, for the blocking screen while TNT cannot be reached
 * past the grace window ("unverified"): the app cannot confirm the membership, but the
 * door reader asks TNT itself, so the member can still try to enter. Shows nothing when
 * this device has no copy for this user. It never polls TNT (no door-event watch here).
 */
export function SavedAccessQr({ userId }: { userId: string }) {
  const pass = useSyncExternalStore(
    noopSubscribe,
    () => readAccessPassSnapshot(userId),
    () => null,
  );
  if (!pass) return null;

  return (
    <section className="flex w-full flex-col items-center gap-3" aria-label="Tu QR de acceso guardado">
      <p className="t-eyebrow">Tu QR de acceso</p>
      <div className="w-full max-w-[18rem] rounded-hero bg-qr-plate p-2 shadow-hero">
        {/* Data URL image: the SVG never runs as markup in the page. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(pass.svg)}`}
          alt={`Código QR de acceso de ${pass.memberName}`}
          className="block aspect-square w-full"
        />
      </div>
      <p className="num text-xl font-bold tracking-[0.2em] text-ink">{pass.memberCode}</p>
      <p className="card-quiet t-meta flex items-start gap-2 text-left text-warning-soft">
        <WifiOff className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> Es el QR guardado en este teléfono. Muéstralo en la puerta; si
        no te deja pasar, consulta en recepción.
      </p>
    </section>
  );
}
