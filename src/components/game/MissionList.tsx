import { Check } from "lucide-react";
import { IconTile } from "@/components/ui/IconTile";
import { SectionHeader } from "@/components/ui/SectionHeader";
import type { Mission } from "@/domain/missions";
import { formatInteger } from "@/lib/formatNumber";
import { ProgressBar, SegmentedProgress } from "./ProgressBar";

export function MissionList({ missions }: { missions: Mission[] }) {
  return (
    <section>
      <SectionHeader title="Misiones" />
      <ul className="card flex flex-col divide-y divide-hairline py-1">
        {missions.map((m) => (
          <li key={m.id} className="flex items-center gap-3 py-3">
            {m.completed && <IconTile icon={Check} tone="success" />}
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className={`t-headline text-[15px] ${m.completed ? "text-muted line-through" : ""}`}>{m.title}</span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {m.daily && <span className="chip">Cada día</span>}
                  <span className="chip-reward num">+{formatInteger(m.xp)} XP</span>
                </span>
              </div>
              <div className="mt-2 flex items-center gap-3">
                <div className="flex-1">
                  {m.target > 0 && m.target <= 7 ? (
                    <SegmentedProgress value={m.progress} total={m.target} label={m.title} />
                  ) : (
                    <ProgressBar
                      ratio={m.target ? m.progress / m.target : 0}
                      color={m.completed ? "bg-success" : undefined}
                      className="h-2"
                    />
                  )}
                </div>
                <span className="t-meta num shrink-0">
                  {m.progress}/{m.target}
                </span>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
