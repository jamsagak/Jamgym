/**
 * How an exercise is measured and shown: bodyweight work progresses by reps and sets (never
 * by weight), and timed holds count seconds instead of reps. Pure helpers shared by the
 * progression engine and every screen that prints a prescription.
 */

/** Holds measured in seconds (plank, side plank, wall sit, dead hang...). */
const TIMED_NAME_RE = /\b(plancha|plank|isom[eé]tric[oa]s?|hollow hold|wall sit|sentadilla en pared|colgad[oa] pasiv[oa]|dead hang)\b/i;
/** Catalog notes such as "Las repeticiones representan segundos." */
const SECONDS_NOTE_RE = /\brepeticiones representan segundos\b/i;

export function isTimedExercise(e: { name: string; notes?: string | null }): boolean {
  return TIMED_NAME_RE.test(e.name) || SECONDS_NOTE_RE.test(e.notes ?? "");
}

/**
 * Catalog notes as shown on screen: the old "Las repeticiones representan segundos" hint is
 * dropped (the screen already says seconds), keeping "por lado" as "Segundos por lado.".
 * The stored note is unchanged, since isTimedExercise still reads it. Null when nothing is left.
 */
export function exerciseNoteForDisplay(notes: string | null | undefined): string | null {
  const text = (notes ?? "")
    .replace(/\blas repeticiones representan segundos( por lado)?\.?/i, (_, perSide?: string) => (perSide ? "Segundos por lado." : ""))
    .trim();
  return text || null;
}

/** No weight step (incrementKg 0): the exercise progresses by reps, then sets. */
export function isLoadlessExercise(e: { incrementKg: number }): boolean {
  return !(e.incrementKg > 0);
}

/** Unit after a rep count: "reps" or "s" for timed holds. */
export function repUnit(timed: boolean): string {
  return timed ? "s" : "reps";
}

/** Word for the rep count in sentences. */
export function repWord(timed: boolean): string {
  return timed ? "segundos" : "repeticiones";
}

/** What the load chip of a prescription says. Never "0 kg". */
export type LoadLabel = { kind: "kg"; kg: number } | { kind: "bodyweight" } | { kind: "choose" } | { kind: "none" };

export function loadLabel(weightKg: number | null, bodyweight: boolean): LoadLabel {
  if (weightKg !== null && weightKg > 0) return { kind: "kg", kg: weightKg };
  if (bodyweight) return { kind: "bodyweight" };
  return weightKg === null ? { kind: "choose" } : { kind: "none" };
}

export const LOAD_LABEL_TEXT: Record<Exclude<LoadLabel["kind"], "kg">, string> = {
  bodyweight: "Peso corporal",
  choose: "Elige peso",
  none: "Sin carga",
};
