import { formatRange, type MesocyclePhase } from "@/domain/periodization";
import { PHASE_STYLES } from "./phaseStyles";

/** Small chip with this week's mesocycle phase and effort target, e.g. "Semana 2 · Carga · esfuerzo 7–8". */
export function PhaseChip({ phase, className = "" }: { phase: MesocyclePhase; className?: string }) {
  const week = phase.phase === "adaptation" ? "Semana 0" : `Semana ${phase.weekInCycle}`;
  return (
    <span className={`chip ${PHASE_STYLES[phase.phase].chip} ${className}`} title={`${phase.title}. ${phase.explanation}`}>
      {week} · {phase.label} · esfuerzo {formatRange(phase.rpeRange)}
    </span>
  );
}
