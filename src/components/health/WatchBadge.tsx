import { Watch } from "lucide-react";

/** Marks data imported from the watch (Google Health). */
export function WatchBadge() {
  return (
    <span className="chip h-5 gap-1 bg-info/12 px-2 text-[11px] text-info-soft" title="Importado del reloj (Google Health)">
      <Watch className="size-3" aria-hidden="true" /> Reloj
    </span>
  );
}
