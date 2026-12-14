"use client";

import { BellRing, CalendarClock, Megaphone, Smartphone, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cancelCampaignAction } from "@/app/admin/notificaciones/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import type { CampaignStatus } from "@/domain/campaigns";

export interface CampaignHistoryItem {
  id: string;
  title: string;
  body: string;
  audienceLabel: string;
  status: CampaignStatus;
  statusLabel: string;
  when: string;
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  canCancel: boolean;
}

const STATUS_CHIP: Record<CampaignStatus, string> = {
  scheduled: "chip-brand",
  sending: "chip-brand",
  sent: "chip-success",
  canceled: "chip",
  expired: "chip",
};

/** Past and scheduled campaigns with their counts; a scheduled one can be canceled (with confirmation). */
export function CampaignHistory({ items }: { items: CampaignHistoryItem[] }) {
  const router = useRouter();
  const { show } = useToast();
  const [pending, startTransition] = useTransition();
  const [canceling, setCanceling] = useState<CampaignHistoryItem | null>(null);

  if (!items.length) {
    return (
      <div className="card">
        <EmptyState icon={Megaphone} title="Aún no enviaste notificaciones" body="Aquí verás las que envíes o programes, con cuántas personas las recibieron." compact />
      </div>
    );
  }

  const cancel = (item: CampaignHistoryItem) =>
    startTransition(async () => {
      const result = await cancelCampaignAction(item.id);
      setCanceling(null);
      if (!result.ok) {
        show({ variant: "error", title: result.error });
        return;
      }
      show({ variant: "info", title: "Notificación cancelada" });
      router.refresh();
    });

  return (
    <>
      <ul className="list-group">
        {items.map((c) => (
          <li key={c.id} className="flex flex-col gap-1.5 px-4 py-3">
            <div className="flex items-start gap-2">
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold text-ink">{c.title}</span>
                <span className="t-meta line-clamp-2 block">{c.body}</span>
              </span>
              <span className={`${STATUS_CHIP[c.status]} shrink-0`}>{c.statusLabel}</span>
            </div>
            <p className="t-meta flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1">
                <CalendarClock className="size-3.5" aria-hidden="true" />
                {c.when.charAt(0).toUpperCase() + c.when.slice(1)}
              </span>
              <span>{c.audienceLabel}</span>
            </p>
            {c.status === "sent" && (
              <p className="t-meta flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="inline-flex items-center gap-1">
                  <BellRing className="size-3.5" aria-hidden="true" />
                  <span className="num">{c.recipientCount}</span> en la app
                </span>
                <span className="inline-flex items-center gap-1">
                  <Smartphone className="size-3.5" aria-hidden="true" />
                  <span className="num">{c.sentCount}</span> en el celular
                </span>
                {c.failedCount > 0 && (
                  <span>
                    <span className="num">{c.failedCount}</span> no se entregaron
                  </span>
                )}
              </p>
            )}
            {c.canCancel && (
              <button type="button" className="btn-danger-quiet btn-sm -ml-3 self-start" disabled={pending} onClick={() => setCanceling(c)}>
                <X className="size-4" aria-hidden="true" /> Cancelar envío
              </button>
            )}
          </li>
        ))}
      </ul>

      {canceling && (
        <BottomSheet
          title="¿Cancelar esta notificación?"
          subtitle={`“${canceling.title}” no se enviará ${canceling.when}.`}
          onClose={() => setCanceling(null)}
          footer={
            <div className="flex gap-2">
              <button type="button" className="btn-neutral flex-1" onClick={() => setCanceling(null)}>
                Volver
              </button>
              <button type="button" className="btn-danger flex-1" disabled={pending} onClick={() => cancel(canceling)}>
                Cancelar envío
              </button>
            </div>
          }
        >
          <p className="t-meta pb-2">Seguirá en el historial como cancelada y no cuenta para el máximo diario.</p>
        </BottomSheet>
      )}
    </>
  );
}
