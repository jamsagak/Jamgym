import { ProgressBar } from "@/components/game/ProgressBar";
import type { WeekProgress } from "@/server/together/ranking";

/** "Tu semana": sessions done against the ones planned in the routine (self only, no rank). */
export function MyWeekProgress({ progress }: { progress: WeekProgress | null }) {
  if (!progress || progress.planned === 0) {
    return <p className="card text-sm text-muted">Sin plan esta semana.</p>;
  }
  const { planned, done } = progress;
  return (
    <div className="card flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-medium">Tu semana</p>
        <p className="num text-sm text-ink-2">
          {done}/{planned} {planned === 1 ? "sesión" : "sesiones"}
        </p>
      </div>
      <ProgressBar ratio={done / planned} color={done >= planned ? "bg-success" : "bg-brand"} />
    </div>
  );
}
