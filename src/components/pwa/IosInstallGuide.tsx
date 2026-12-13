"use client";

import { Ellipsis, Share, SquarePlus } from "lucide-react";
import type { ReactNode } from "react";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { brand } from "@/brand";

/** Inline icon that mirrors what the person sees in the browser's own toolbar. */
function Glyph({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <span
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      className="mx-0.5 inline-flex size-7 items-center justify-center rounded-control border border-hairline bg-raised align-middle text-ink"
    >
      {children}
    </span>
  );
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span
        aria-hidden="true"
        className="num flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-tint-strong text-sm font-bold text-accent-soft ring-1 ring-brand-line"
      >
        {n}
      </span>
      <p className="t-body pt-1 text-ink-2">{children}</p>
    </li>
  );
}

/**
 * iPhone has no install button for web apps: this sheet walks through Share → "Agregar a
 * inicio" for the browser in use. Safari shows Share in its bottom bar (or behind "⋯" on
 * newer iOS); Chrome shows it at the top right, next to the address.
 */
export function IosInstallGuide({ browser, onClose }: { browser: "safari" | "chrome"; onClose: () => void }) {
  const share = (
    <Glyph label="Compartir">
      <Share className="size-4" aria-hidden="true" />
    </Glyph>
  );
  return (
    <BottomSheet title="Instalar la app" subtitle={`Así queda ${brand.shortName} en tu pantalla de inicio, como una app más.`} onClose={onClose}>
      <ol className="flex flex-col gap-4 pt-1">
        {browser === "safari" ? (
          <Step n={1}>
            Toca {share} en la barra de abajo. Si no lo ves, toca{" "}
            <Glyph label="Más opciones">
              <Ellipsis className="size-4" aria-hidden="true" />
            </Glyph>{" "}
            y luego <span className="font-semibold text-ink">Compartir</span>.
          </Step>
        ) : (
          <Step n={1}>Toca {share} arriba a la derecha, junto a la dirección de la página.</Step>
        )}
        <Step n={2}>
          Desliza hacia abajo y elige{" "}
          <span className="whitespace-nowrap font-semibold text-ink">
            <Glyph>
              <SquarePlus className="size-4" aria-hidden="true" />
            </Glyph>{" "}
            Agregar a inicio
          </span>
          .
        </Step>
        <Step n={3}>
          Toca <span className="font-semibold text-ink">Agregar</span> arriba a la derecha. Listo: ábrela desde su ícono.
        </Step>
      </ol>
      <button type="button" onClick={onClose} className="btn-secondary mt-6 h-12 w-full">
        Entendido
      </button>
    </BottomSheet>
  );
}
