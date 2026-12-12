import { CalendarDays, Check } from "lucide-react";
import { ListRow } from "@/components/ui/ListRow";
import { ProgressRing } from "@/components/ui/ProgressRing";
import type { WeekProgress } from "@/server/together/ranking";

/** "Tu semana": sessions done against the ones planned in the routine (self only, no rank). */
export function MyWeekProgress({ progress }: { progress: WeekProgress | null }) {
  if (!progress || progress.planned === 0) {
    return (
      <div className="list-group">
        {progress ? (
          // Active routine, but nothing planned this week (e.g. it starts next week).
          <ListRow href="/rutina" icon={CalendarDays} title="Sin plan esta semana" subtitle="Revisa los días de tu rutina" chevron />
        ) : (
          <ListRow href="/rutina" icon={CalendarDays} title="Necesitas una rutina activa para entrar al ranking" chevron />
        )}
      </div>
    );
  }
  const { planned, done } = progress;
  return (
    <section className="card-hero flex items-center gap-5" aria-label="Tu semana">
      <ProgressRing ratio={done / planned} size={88} stroke={7} label={`${done} de ${planned} entrenamientos esta semana`}>
        <span className="num-display text-2xl leading-none text-accent">
          {done}
          <span className="text-muted">/{planned}</span>
        </span>
      </ProgressRing>
      <div className="min-w-0 flex-1">
        <p className="t-title text-[22px] leading-tight">Tu semana</p>
        <p className="t-meta mt-1 text-ink-2">Entrenamientos de tu plan</p>
        {done >= planned && (
          <p className="chip-success mt-3">
            <Check className="size-3.5" aria-hidden="true" /> Semana cumplida
          </p>
        )}
      </div>
    </section>
  );
}
