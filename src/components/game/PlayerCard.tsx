import { Zap } from "lucide-react";
import type { LevelProgress } from "@/domain/xp";
import { ProgressBar } from "./ProgressBar";

export function PlayerCard({ name, progress }: { name: string; progress: LevelProgress }) {
  return (
    <section className="card bg-gradient-to-br from-brand/10 via-surface to-surface">
      <div className="flex items-center gap-4">
        <div className="flex size-16 shrink-0 flex-col items-center justify-center rounded-2xl border border-brand-strong/40 bg-canvas">
          <span className="text-[10px] font-semibold tracking-wider text-accent uppercase">Nivel</span>
          <span className="num text-2xl leading-none font-bold">{progress.level}</span>
        </div>
        <div className="flex-1">
          <p className="font-display text-lg font-extrabold">{name || "Atleta"}</p>
          <p className="flex items-center gap-1 text-sm text-muted">
            <Zap className="size-4 text-accent" />
            <span className="num">{progress.xp}</span> XP totales
          </p>
          <ProgressBar ratio={progress.ratio} className="mt-2 h-2.5" />
          <p className="num mt-1 text-xs text-faint">
            {progress.current} / {progress.needed} XP para el nivel {progress.level + 1}
          </p>
        </div>
      </div>
    </section>
  );
}
