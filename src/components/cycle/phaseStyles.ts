import type { MesocyclePhaseKey } from "@/domain/periodization";

/** Accent per mesocycle phase: segment fill, chip and text colors (phase tokens live in src/brand). */
export const PHASE_STYLES: Record<MesocyclePhaseKey, { bar: string; chip: string; text: string }> = {
  adaptation: { bar: "bg-faint", chip: "bg-raised text-ink-2", text: "text-ink-2" },
  base: { bar: "bg-phase-base", chip: "bg-phase-base/15 text-phase-base", text: "text-phase-base" },
  load: { bar: "bg-phase-load", chip: "bg-phase-load/15 text-phase-load", text: "text-phase-load" },
  peak: { bar: "bg-phase-peak", chip: "bg-phase-peak/15 text-phase-peak", text: "text-phase-peak" },
  deload: { bar: "bg-phase-deload", chip: "bg-phase-deload/15 text-phase-deload", text: "text-phase-deload" },
};

const dateFmt = new Intl.DateTimeFormat("es", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });

/** "lunes, 7 dic". */
export function formatPhaseDate(date: string): string {
  return dateFmt.format(new Date(`${date}T00:00:00Z`));
}
