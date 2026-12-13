/**
 * Alternatives for an exercise in a routine ("Reemplazar"): pure ranking over the
 * exercise catalog, shared by the routine editor, the guided player and the coach.
 */
import { isAvailableWithEquipment, normalizeEquipmentName as normalize } from "./equipment";
import { isCompoundExercise } from "./training";
import { MUSCLE_GROUP_LABELS, MUSCLE_GROUPS, type EquipmentItem, type ExerciseType, type MuscleGroup } from "./types";

export interface AlternativeCandidate {
  id: string;
  name: string;
  type: ExerciseType;
  muscleGroup: MuscleGroup;
  equipment: string;
}

/** Movement families, detected from the (Spanish) exercise name. */
export type MovementPattern =
  | "horizontal_push"
  | "vertical_push"
  | "fly"
  | "vertical_pull"
  | "horizontal_pull"
  | "straight_arm_pull"
  | "squat"
  | "lunge"
  | "hinge"
  | "glute_bridge"
  | "knee_flexion"
  | "knee_extension"
  | "calf_raise"
  | "hip_abduction"
  | "hip_adduction"
  | "glute_kickback"
  | "biceps_curl"
  | "triceps_extension"
  | "shoulder_raise"
  | "rear_delt"
  | "shrug"
  | "core_flexion"
  | "core_stability"
  | "walk_run"
  | "cycle"
  | "row_erg";

/** First match wins: specific names come before the generic ones they contain. */
const PATTERNS: [RegExp, MovementPattern][] = [
  [/curl femoral/, "knee_flexion"],
  [/extension de cuadriceps/, "knee_extension"],
  [/talones|gemelo/, "calf_raise"],
  [/abductor/, "hip_abduction"],
  [/aductor/, "hip_adduction"],
  [/patada de gluteo/, "glute_kickback"],
  [/elevacion de piernas|crunch|rueda abdominal|giros rusos/, "core_flexion"],
  [/plancha|pallof/, "core_stability"],
  [/brazos rectos|pull-?over/, "straight_arm_pull"],
  [/remo ergometro/, "row_erg"],
  [/remo al menton|elevaciones? (laterales|frontales)/, "shoulder_raise"],
  [/pajaros|face pull/, "rear_delt"],
  [/encogimiento/, "shrug"],
  [/jalon|dominada/, "vertical_pull"],
  [/remo/, "horizontal_pull"],
  [/press militar|press de hombros|press arnold/, "vertical_push"],
  [/apertura|contractora|cruce|pec deck/, "fly"],
  [/press de banca|press de pecho|press inclinado|flexion|fondos(?! en banco)/, "horizontal_push"],
  [/zancada|bulgara|step-?up/, "lunge"],
  [/sentadilla|prensa|hack/, "squat"],
  [/peso muerto|buenos dias|hiperextension|swing/, "hinge"],
  [/hip thrust|puente/, "glute_bridge"],
  [/curl/, "biceps_curl"],
  [/triceps|press frances|fondos en banco/, "triceps_extension"],
  [/caminata|correr|cinta|escaladora|eliptica/, "walk_run"],
  [/bici/, "cycle"],
];

export function movementPattern(name: string): MovementPattern | null {
  const n = normalize(name);
  for (const [re, pattern] of PATTERNS) if (re.test(n)) return pattern;
  return null;
}

const STOP_WORDS = new Set(["con", "de", "del", "en", "la", "el", "los", "las", "a", "al", "una", "un", "y", "sobre"]);
const nameTokens = (name: string) => new Set(normalize(name).split(/[^a-z0-9]+/).filter((t) => t.length > 2 && !STOP_WORDS.has(t)));

/** Whether the athlete can do it; an unknown equipment list (no profile yet) allows everything. */
export function isCompatible(e: Pick<AlternativeCandidate, "equipment">, equipment: readonly EquipmentItem[] | null): boolean {
  return !equipment?.length || isAvailableWithEquipment(e.equipment, equipment);
}

/** Similarity score of `candidate` as a replacement for `target` (higher is better; 0 = unrelated). */
export function alternativeScore(target: AlternativeCandidate, candidate: AlternativeCandidate): number {
  if (candidate.type !== target.type) return 0;
  const sameMuscle = candidate.muscleGroup === target.muscleGroup;
  const pattern = movementPattern(target.name);
  const samePattern = pattern !== null && movementPattern(candidate.name) === pattern;
  if (!sameMuscle && !samePattern) return 0;

  let score = (sameMuscle ? 100 : 0) + (samePattern ? 60 : 0);
  if (isCompoundExercise(candidate) === isCompoundExercise(target)) score += 15;
  if (normalize(candidate.equipment) === normalize(target.equipment)) score += 10;
  const tokens = nameTokens(target.name);
  const shared = [...nameTokens(candidate.name)].filter((t) => tokens.has(t)).length;
  return score + Math.min(3, shared) * 4;
}

export interface RankAlternativesOptions {
  /** Athlete's equipment (multi-select); null/empty = unknown, nothing is filtered out. */
  equipment: readonly EquipmentItem[] | null;
  /** Exercises that must not be suggested (e.g. the ones already in that day). The target is always excluded. */
  excludeIds?: Iterable<string>;
  limit?: number;
}

/**
 * Replacement candidates for `target`, best first: same type only, doable with the
 * athlete's equipment, not already in the day; ranked by same muscle group, then
 * the same movement (name heuristics), compound/isolation match, same equipment and
 * shared name words. Ties break alphabetically.
 */
export function rankAlternatives<T extends AlternativeCandidate>(target: AlternativeCandidate, catalog: readonly T[], options: RankAlternativesOptions): T[] {
  const exclude = new Set(options.excludeIds ?? []);
  exclude.add(target.id);
  return catalog
    .filter((c) => !exclude.has(c.id) && isCompatible(c, options.equipment))
    .map((c) => ({ c, score: alternativeScore(target, c) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.c.name.localeCompare(b.c.name, "es"))
    .slice(0, options.limit ?? 10)
    .map((x) => x.c);
}

/**
 * Accent-insensitive search over the catalog: every word of the query must appear in
 * the name, the equipment or the muscle group label. Name-prefix matches come first.
 */
export function searchCatalog<T extends AlternativeCandidate>(catalog: readonly T[], query: string, limit = 30): T[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const q = words.join(" ");
  return catalog
    .map((c) => {
      const name = normalize(c.name);
      const haystack = `${name} ${normalize(c.equipment)} ${normalize(MUSCLE_GROUP_LABELS[c.muscleGroup])}`;
      if (!words.every((w) => haystack.includes(w))) return null;
      return { c, rank: name.startsWith(q) ? 0 : name.includes(q) ? 1 : 2 };
    })
    .filter((x): x is { c: T; rank: number } => x !== null)
    .sort((a, b) => a.rank - b.rank || a.c.name.localeCompare(b.c.name, "es"))
    .slice(0, limit)
    .map((x) => x.c);
}

/** Catalog for "Agregar ejercicio": compatible exercises not in the day, by muscle group order then name. */
export function browseCatalog<T extends AlternativeCandidate>(
  catalog: readonly T[],
  options: Pick<RankAlternativesOptions, "equipment" | "excludeIds">,
): T[] {
  const exclude = new Set(options.excludeIds ?? []);
  const order = (m: MuscleGroup) => MUSCLE_GROUPS.indexOf(m);
  return catalog
    .filter((c) => !exclude.has(c.id) && isCompatible(c, options.equipment))
    .sort((a, b) => order(a.muscleGroup) - order(b.muscleGroup) || a.name.localeCompare(b.name, "es"));
}
