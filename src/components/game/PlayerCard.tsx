import { Zap } from "lucide-react";
import { ProgressRing } from "@/components/ui/ProgressRing";
import type { LevelProgress } from "@/domain/xp";
import { ProgressBar } from "./ProgressBar";

/**
 * Level and XP. `strip` (Hoy) is a slim row with the level ring and the XP bar; `hero`
 * (Perfil, friend profiles) is the full card with the name and total XP.
 */
export function PlayerCard({
  name,
  progress,
  variant = "hero",
}: {
  name: string;
  progress: LevelProgress;
  variant?: "strip" | "hero";
}) {
  const toNext = Math.max(0, progress.needed - progress.current);

  if (variant === "strip") {
    return (
      <section className="card-quiet flex items-center gap-3 py-3" aria-label="Tu nivel">
        <ProgressRing
          ratio={progress.ratio}
          size={44}
          stroke={4}
          label={`Nivel ${progress.level}: ${progress.current} de ${progress.needed} XP`}
        >
          <span className="num-display text-lg leading-none text-ink">{progress.level}</span>
        </ProgressRing>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <p className="t-headline text-[15px]">Nivel {progress.level}</p>
            <p className="t-meta">
              <span className="num">{toNext}</span> XP para subir
            </p>
          </div>
          <ProgressBar ratio={progress.ratio} className="mt-2 h-1.5" spark />
        </div>
      </section>
    );
  }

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
