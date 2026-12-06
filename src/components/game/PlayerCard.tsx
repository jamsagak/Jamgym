import { Zap } from "lucide-react";
import type { LevelProgress } from "@/domain/xp";
import { ProgressBar } from "./ProgressBar";

export function PlayerCard({ name, progress }: { name: string; progress: LevelProgress }) {
  return (
    <section className="card bg-gradient-to-br from-lime-400/10 via-zinc-900 to-zinc-900">
      <div className="flex items-center gap-4">
        <div className="flex size-16 shrink-0 flex-col items-center justify-center rounded-2xl border border-lime-400/40 bg-zinc-950">
          <span className="text-[10px] font-semibold tracking-wider text-lime-300 uppercase">Nivel</span>
          <span className="text-2xl leading-none font-black">{progress.level}</span>
        </div>
        <div className="flex-1">
          <p className="text-lg font-bold">{name || "Atleta"}</p>
          <p className="flex items-center gap-1 text-sm text-zinc-400">
            <Zap className="size-4 text-lime-300" />
            {progress.xp} XP totales
          </p>
          <ProgressBar ratio={progress.ratio} className="mt-2 h-2.5" />
          <p className="mt-1 text-xs text-zinc-500">
            {progress.current} / {progress.needed} XP para el nivel {progress.level + 1}
          </p>
        </div>
      </div>
    </section>
  );
}
