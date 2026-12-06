import type { MesocyclePhaseKey } from "@/domain/periodization";

/** Accent per mesocycle phase: segment fill, chip and text colors. */
export const PHASE_STYLES: Record<MesocyclePhaseKey, { bar: string; chip: string; text: string }> = {
  adaptation: { bar: "bg-zinc-500", chip: "bg-zinc-800 text-zinc-300", text: "text-zinc-300" },
  base: { bar: "bg-sky-400", chip: "bg-sky-400/15 text-sky-200", text: "text-sky-200" },
  load: { bar: "bg-lime-400", chip: "bg-lime-400/15 text-lime-200", text: "text-lime-200" },
  peak: { bar: "bg-orange-400", chip: "bg-orange-400/15 text-orange-200", text: "text-orange-200" },
  deload: { bar: "bg-violet-400", chip: "bg-violet-400/15 text-violet-200", text: "text-violet-200" },
};

const dateFmt = new Intl.DateTimeFormat("es", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });

/** "lunes, 7 dic". */
export function formatPhaseDate(date: string): string {
  return dateFmt.format(new Date(`${date}T00:00:00Z`));
}
