"use client";

import { Copy, RefreshCw, Share2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { create as createQr } from "qrcode";
import { useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { rotateInviteLinkAction } from "@/app/amigos/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { useToast } from "@/components/ui/Toast";
import { brand } from "@/brand";

const noopSubscribe = () => () => {};

/** QR code drawn as one SVG path (computed in the browser; nothing is sent anywhere). */
function QrCode({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const qr = createQr(text, { errorCorrectionLevel: "M" });
    const n = qr.modules.size;
    let d = "";
    for (let row = 0; row < n; row += 1) {
      for (let col = 0; col < n; col += 1) {
        if (qr.modules.get(row, col)) d += `M${col + 2} ${row + 2}h1v1h-1z`;
      }
    }
    return { size: n + 4, path: d };
  }, [text]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Código QR de tu enlace" className="size-52 rounded-control bg-qr-plate" shapeRendering="crispEdges">
      <path d={path} className="fill-canvas" />
    </svg>
  );
}

/** "Mi enlace": personal link + QR to add me as a friend (rotatable). */
export function InviteLinkCard({ token, username }: { token: string; username: string }) {
  const { show } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirmRotate, setConfirmRotate] = useState(false);
  const origin = useSyncExternalStore(noopSubscribe, () => window.location.origin, () => "");
  const url = origin ? `${origin}/amigos/agregar/${token}` : "";
  const canShare = useSyncExternalStore(noopSubscribe, () => typeof navigator.share === "function", () => false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      show({ title: "Enlace copiado", variant: "info" });
    } catch {
      show({ title: "No se pudo copiar. Mantén presionado el enlace para copiarlo.", variant: "error" });
    }
  };

  const share = async () => {
    try {
      await navigator.share({ title: brand.name, text: `Agrégame como amigo en ${brand.name} (@${username})`, url });
    } catch {
      // Cancelled by the person: nothing to do.
    }
  };

  const rotate = () =>
    startTransition(async () => {
      const result = await rotateInviteLinkAction();
      if (result.ok) {
        show({ title: "Enlace nuevo creado. El anterior ya no funciona.", variant: "info" });
        setConfirmRotate(false);
        router.refresh();
      } else show({ title: result.error, variant: "error" });
    });

  return (
    <section className="card flex flex-col items-center gap-4 text-center">
      <p className="t-body">
        Comparte este enlace o enseña el código QR. Quien lo abra con su cuenta de {brand.shortName} podrá enviarte una solicitud de amistad.
      </p>
      <div className="rounded-card bg-qr-plate p-3 shadow-hero">{url ? <QrCode text={url} /> : <div className="size-52 rounded-control bg-raised" />}</div>
      <p className="num w-full truncate rounded-control border border-hairline bg-canvas px-3.5 py-3 text-xs text-ink-2 select-all">{url}</p>
      <div className="flex w-full gap-2">
        <button type="button" className="btn-primary flex-1" onClick={copy} disabled={!url}>
          <Copy className="size-5" strokeWidth={1.75} /> Copiar
        </button>
        {canShare && (
          <button type="button" className="btn-secondary h-12 flex-1" onClick={share} disabled={!url}>
            <Share2 className="size-5" strokeWidth={1.75} /> Compartir
          </button>
        )}
      </div>
      <p className="t-meta">
        {brand.shortName} sigue siendo solo con invitación: el enlace no da acceso a la app a quien no esté invitado.
      </p>
      <button type="button" className="btn-ghost btn-sm" onClick={() => setConfirmRotate(true)}>
        <RefreshCw className="size-4" strokeWidth={1.75} /> Crear un enlace nuevo
      </button>

      {confirmRotate && (
        <BottomSheet
          title="¿Crear un enlace nuevo?"
          subtitle="El enlace y el QR actuales dejarán de funcionar."
          onClose={() => setConfirmRotate(false)}
          footer={
            <div className="flex gap-2">
              <button type="button" className="btn-secondary flex-1" onClick={() => setConfirmRotate(false)}>
                Cancelar
              </button>
              <button type="button" className="btn-primary flex-1" disabled={pending} onClick={rotate}>
                Crear enlace nuevo
              </button>
            </div>
          }
        >
          <span />
        </BottomSheet>
      )}
    </section>
  );
}
