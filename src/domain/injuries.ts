/**
 * Injuries typed in the questionnaire ("me molesta la rodilla derecha") mapped to body areas,
 * and the exercises that load each area the most. The starter routine leaves those out, so
 * the next candidate for the same muscle takes their place. Simple keyword rules, not a
 * diagnosis: the copy always sends the member to their trainer too. Pure.
 */

export const INJURY_AREAS = ["knee", "shoulder", "lower_back", "wrist", "elbow", "ankle"] as const;
export type InjuryArea = (typeof INJURY_AREAS)[number];

/** Each area with its article, for sentences ("los ejercicios que más cargan la rodilla"). */
export const INJURY_AREA_LABELS: Record<InjuryArea, string> = {
  knee: "la rodilla",
  shoulder: "el hombro",
  lower_back: "la espalda baja",
  wrist: "la muñeca",
  elbow: "el codo",
  ankle: "el tobillo",
};

/** Lowercase, accents removed, single spaces. */
function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Words that name each area in what members type (normalized text). */
const AREA_KEYWORDS: Record<InjuryArea, RegExp> = {
  knee: /\b(rodillas?|meniscos?|rotulas?|ligamentos? cruzados?|lca|condromalacia)\b/,
  shoulder: /\b(hombros?|manguito|rotador(es)?|supraespinoso|clavicula)\b/,
  lower_back: /\b(lumbar(es)?|lumbago|lumbalgia|ciatica|ciatico|hernia discal|discos? (lumbar|herniado)|espalda(?! alta))\b/,
  wrist: /\b(munecas?|tunel carpiano)\b/,
  elbow: /\b(codos?|epicondilitis|epitrocleitis|codo de tenista)\b/,
  ankle: /\b(tobillos?|aquiles|talon de aquiles)\b/,
};

/** Areas named in the injuries text, in INJURY_AREAS order. */
export function injuryAreas(injuries: string | null | undefined): InjuryArea[] {
  const text = normalize(injuries ?? "");
  if (!text) return [];
  return INJURY_AREAS.filter((area) => AREA_KEYWORDS[area].test(text));
}

/** Exercises (by normalized name) that load each area the most. */
const RISKY_EXERCISES: Record<InjuryArea, RegExp> = {
  // Deep knee flexion, impact and knee-dominant machines.
  knee: /\b(sentadillas?|zancadas?|estocadas?|lunges?|bulgara|prensa|extension de (cuadriceps|piernas)|step-?up|saltar|saltos?|correr|escaladora|pistol)\b/,
  // Overhead pressing, raises, upright rows, dips and hanging.
  shoulder:
    /\b(press militar|press de hombros|press arnold|press tras nuca|press por encima|elevaciones? (laterales?|frontales?)|remo al menton|fondos|dominadas?|jalon tras nuca|pull-?over)\b/,
  // Spinal loading and flexion under load.
  lower_back:
    /(^sentadilla$|\bsentadilla (frontal|trasera|con barra|hack)\b|\bpeso muerto\b|\bbuenos dias\b|\bremo con barra\b|\bremo en t\b|\bhiperextensiones\b|\bswing\b|\bgiros rusos\b|\brueda abdominal\b|\belevacion de piernas colgado\b|\bremo ergometro\b)/,
  // Loaded wrist extension.
  wrist: /(\bflexiones\b|\bfondos\b|\bcurl con barra\b|^press de banca$|\bpress de banca agarre cerrado\b|\bextension de triceps con barra\b|\bsentadilla frontal\b|\brueda abdominal\b)/,
  // Elbow extension under load and hanging.
  elbow: /\b(press frances|extensi(on|ones) de triceps|rompecraneos|fondos|curl con barra|curl predicador|dominadas?|patada de triceps)\b/,
  // Impact and loaded ankle flexion.
  ankle: /\b(saltar|saltos?|correr|zancadas?|step-?up|elevacion de talones|escaladora|bulgara)\b/,
};

/** Whether an exercise loads any of the injured areas (the starter routine leaves it out). */
export function isRiskyForInjuries(exerciseName: string, areas: readonly InjuryArea[]): boolean {
  if (!areas.length) return false;
  const name = normalize(exerciseName);
  return areas.some((area) => RISKY_EXERCISES[area].test(name));
}

/** "la rodilla", "la rodilla y el hombro", "la rodilla, el hombro y el codo". */
export function formatInjuryAreas(areas: readonly InjuryArea[]): string {
  const labels = areas.map((a) => INJURY_AREA_LABELS[a]);
  if (labels.length <= 1) return labels[0] ?? "";
  return `${labels.slice(0, -1).join(", ")} y ${labels.at(-1)}`;
}
