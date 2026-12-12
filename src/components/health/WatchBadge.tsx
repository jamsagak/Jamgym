import { Watch } from "lucide-react";

/** Marks data imported from the watch (Google Health). */
export function WatchBadge() {
  return (
    <span className="chip gap-1 bg-info/15 px-2 py-0.5 text-xs text-info-soft" title="Importado del reloj (Google Health)">
      <Watch className="size-3" aria-hidden="true" /> Reloj
    </span>
  );
}
