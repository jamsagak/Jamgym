import { brand } from "@/brand";
import { CAMPAIGN_BODY_MAX, CAMPAIGN_TITLE_MAX } from "@/domain/campaigns";

/**
 * How a campaign looks on a phone's lock screen: app icon and name, "ahora", the title in bold
 * and the message (two lines, as most phones show it before expanding). Placeholders while empty.
 */
export function CampaignPreview({ title, body }: { title: string; body: string }) {
  const shownTitle = title.trim().slice(0, CAMPAIGN_TITLE_MAX) || "Título de la notificación";
  const shownBody = body.trim().slice(0, CAMPAIGN_BODY_MAX) || "Aquí va el mensaje para los socios.";
  return (
    <div className="rounded-hero bg-canvas p-3 ring-1 ring-hairline" aria-label="Vista previa en el celular">
      <div className="flex gap-3 rounded-card bg-raised/90 p-3 shadow-card backdrop-blur">
        {/* eslint-disable-next-line @next/next/no-img-element -- static app icon, same file the push uses */}
        <img src="/icons/icon-192.png" alt="" width={36} height={36} className="size-9 shrink-0 rounded-lg" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="t-meta truncate font-semibold uppercase">{brand.shortName}</span>
            <span className="t-meta shrink-0">ahora</span>
          </div>
          <p className={`truncate text-[15px] font-semibold ${title.trim() ? "text-ink" : "text-dim"}`}>{shownTitle}</p>
          <p className={`line-clamp-2 text-sm ${body.trim() ? "text-ink-2" : "text-dim"}`}>{shownBody}</p>
        </div>
      </div>
    </div>
  );
}
