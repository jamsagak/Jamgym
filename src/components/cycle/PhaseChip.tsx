import type { MesocyclePhase, MesocyclePhaseKey } from "@/domain/periodization";
import { PHASE_STYLES } from "./phaseStyles";

/** Plain-language intensity per phase; the RPE numbers live in CycleCard's "Esfuerzo objetivo". */
const INTENSITY: Record<MesocyclePhaseKey, string> = {
  adaptation: "intensidad suave",
  base: "intensidad suave",
  load: "intensidad media",
  peak: "intensidad alta",
  deload: "intensidad baja",
};

/** Small chip with this week's mesocycle phase, e.g. "Semana 2 · Carga · intensidad media". */
export function PhaseChip({ phase, className = "" }: { phase: MesocyclePhase; className?: string }) {
  const week = phase.phase === "adaptation" ? null : `Semana ${phase.weekInCycle}`;
  return (
    <span className={`chip ${PHASE_STYLES[phase.phase].chip} ${className}`} title={`${phase.title}. ${phase.explanation}`}>
      {week && `${week} · `}
      {phase.label} · {INTENSITY[phase.phase]}
    </span>
  );
}
