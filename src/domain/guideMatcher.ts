/**
 * Matches an exercise with a Spanish (or English) name to a free-exercise-db entry
 * without AI: the name is translated with a gym vocabulary, then every catalog entry
 * is scored by weighted token overlap, equipment and primary-muscle compatibility.
 * Only confident matches are returned: no image is better than a wrong one.
 * Pure TypeScript.
 */
import type { GuideCatalogEntry } from "./exerciseGuide";
import type { ExerciseType, MuscleGroup } from "./types";

export interface GuideMatchInput {
  name: string;
  /** Free-text equipment as stored on the exercise ("Máquina", "Polea", "Mancuernas"…). */
  equipment?: string | null;
  muscleGroup: MuscleGroup;
  type: ExerciseType;
}

export interface GuideMatch {
  entry: GuideCatalogEntry;
  /** 0–1.15; only matches at or above GUIDE_MATCH_THRESHOLD are returned. */
  score: number;
}

export const GUIDE_MATCH_THRESHOLD = 0.8;
/** Minimum weighted share of the translated name that the entry must cover. */
const MIN_RECALL = 0.7;

// ---------------------------------------------------------------------------
// Vocabulary (Spanish → English). Keys are accent-free and lowercase; the
// longest phrase wins. Values may contain equipment markers like `@machine`.
// ---------------------------------------------------------------------------

type Equipment = "barbell" | "ezbar" | "dumbbell" | "kettlebell" | "cable" | "machine" | "smith" | "band" | "bodyweight" | "ball";

const PHRASES: Record<string, string> = {
  // Chest
  "press de banca": "bench press",
  "press banca": "bench press",
  "press de banco": "bench press",
  "press plano": "bench press",
  "press inclinado": "incline press",
  "press declinado": "decline press",
  "press de pecho": "chest press",
  "press pecho": "chest press",
  "press cerrado": "close bench press",
  aperturas: "fly",
  apertura: "fly",
  "aperturas en polea": "cable crossover",
  "aperturas en poleas": "cable crossover",
  "aperturas con polea": "cable crossover",
  "aperturas inversas": "reverse fly",
  "aperturas invertidas": "reverse fly",
  "aperturas posteriores": "reverse fly",
  "cruce de poleas": "cable crossover",
  "cruces de polea": "cable crossover",
  "cruce en polea": "cable crossover",
  crossover: "crossover",
  contractora: "butterfly",
  "pec deck": "butterfly",
  mariposa: "butterfly",
  flexiones: "pushup",
  flexion: "pushup",
  lagartijas: "pushup",
  pullover: "pullover",
  // Shoulders
  "press militar": "military press",
  "press de hombros": "shoulder press",
  "press de hombro": "shoulder press",
  "press hombros": "shoulder press",
  "press arnold": "arnold press",
  "elevaciones laterales": "lateral raise",
  "elevacion lateral": "lateral raise",
  "elevaciones frontales": "front raise",
  "elevacion frontal": "front raise",
  pajaros: "reverse fly",
  pajaro: "reverse fly",
  "face pull": "face pull",
  "jalon a la cara": "face pull",
  "remo al menton": "upright row",
  "remo al cuello": "upright row",
  encogimientos: "shrug",
  "encogimientos de hombros": "shrug",
  "encogimiento de hombros": "shrug",
  // Back
  "peso muerto": "deadlift",
  "peso muerto rumano": "romanian deadlift",
  "peso muerto sumo": "sumo deadlift",
  "peso muerto con piernas rigidas": "stiff legged deadlift",
  "peso muerto piernas rigidas": "stiff legged deadlift",
  "peso muerto a una pierna": "one legged deadlift",
  remo: "row",
  "remo invertido": "inverted row",
  "remo en t": "t bar row",
  "remo con barra t": "t bar row",
  jalon: "pulldown",
  jalones: "pulldown",
  "jalon al pecho": "lat pulldown",
  "jalon dorsal": "lat pulldown",
  "jalon tras nuca": "pulldown behind neck",
  "jalon con brazos rectos": "straight arm pulldown",
  "jalon brazos rectos": "straight arm pulldown",
  "pullover en polea": "straight arm pulldown",
  dominadas: "pullup",
  dominada: "pullup",
  "dominadas supinas": "chinup",
  "dominada supina": "chinup",
  "dominadas asistidas": "assisted pullup",
  "dominada asistida": "assisted pullup",
  hiperextensiones: "hyperextension",
  hiperextension: "hyperextension",
  "extension lumbar": "hyperextension",
  "extensiones lumbares": "hyperextension",
  "extension de espalda": "back extension",
  "buenos dias": "good morning",
  // Arms
  curl: "curl",
  curls: "curl",
  "curl de biceps": "bicep curl",
  "curl en polea": "bicep curl @cable",
  "curl con mancuernas": "bicep curl @dumbbell",
  "curl con mancuerna": "bicep curl @dumbbell",
  "curl biceps": "bicep curl",
  "curl martillo": "hammer curl",
  "curl de martillo": "hammer curl",
  "curl predicador": "preacher curl",
  "curl scott": "preacher curl",
  "curl en banco scott": "preacher curl",
  "curl concentrado": "concentration curl",
  "curl arana": "spider curl",
  "curl invertido": "reverse curl",
  "curl inverso": "reverse curl",
  "curl de muneca": "wrist curl",
  "curl femoral": "lying leg curl",
  "curl femoral acostado": "lying leg curl",
  "curl femoral tumbado": "lying leg curl",
  "curl femoral sentado": "seated leg curl",
  "curl femoral de pie": "standing leg curl",
  "curl de pierna sentado": "seated leg curl",
  "curl de pierna de pie": "standing leg curl",
  "curl de pierna": "leg curl",
  "curl de piernas": "leg curl",
  "curl de isquios": "leg curl",
  "curl nordico": "glute ham raise",
  "curl femoral nordico": "glute ham raise",
  "extension de triceps": "triceps extension",
  "extensiones de triceps": "triceps extension",
  "extension de triceps en polea": "triceps extension @cable",
  "extension de triceps en polea alta": "triceps extension @cable",
  "extension de triceps por encima de la cabeza": "overhead triceps extension",
  "extension de triceps tras nuca": "overhead triceps extension",
  "jalon de triceps": "triceps pushdown",
  "empuje de triceps": "triceps pushdown",
  "triceps en polea": "triceps pushdown",
  pushdown: "pushdown",
  "patada de triceps": "triceps kickback",
  "patadas de triceps": "triceps kickback",
  "press frances": "skullcrusher",
  rompecraneos: "skullcrusher",
  fondos: "dip",
  fondo: "dip",
  "fondos en banco": "bench dip",
  "fondos en paralelas": "parallel bar dip",
  // Legs & glutes
  sentadilla: "squat",
  sentadillas: "squat",
  "sentadilla goblet": "goblet squat",
  "sentadilla copa": "goblet squat",
  "sentadilla frontal": "front squat",
  "sentadilla hack": "hack squat",
  "sentadilla bulgara": "split squat",
  "sentadillas bulgaras": "split squat",
  "sentadilla dividida": "split squat",
  "sentadilla sumo": "plie squat",
  "sentadilla con salto": "jump squat",
  "sentadilla con peso corporal": "bodyweight squat",
  "sentadilla sin peso": "bodyweight squat",
  prensa: "leg press",
  "prensa de piernas": "leg press",
  "prensa de pierna": "leg press",
  "extension de cuadriceps": "leg extension",
  "extensiones de cuadriceps": "leg extension",
  "extension de pierna": "leg extension",
  "extension de piernas": "leg extension",
  "extensiones de pierna": "leg extension",
  zancada: "lunge",
  zancadas: "lunge",
  estocada: "lunge",
  estocadas: "lunge",
  "zancadas caminando": "walking lunge",
  "zancada caminando": "walking lunge",
  "zancada inversa": "rear lunge",
  "zancadas inversas": "rear lunge",
  "zancada hacia atras": "rear lunge",
  "step up": "stepup",
  "subida al cajon": "stepup",
  "subidas al cajon": "stepup",
  "subida al banco": "stepup",
  "subidas al banco": "stepup",
  "subida a banco": "stepup",
  "hip thrust": "hip thrust",
  "empuje de cadera": "hip thrust",
  "puente de gluteo": "glute bridge",
  "puente de gluteos": "glute bridge",
  "puente gluteo": "glute bridge",
  "patada de gluteo": "glute kickback",
  "patada de gluteos": "glute kickback",
  "patada de gluteo en polea": "single leg cable kickback",
  "patada de gluteos en polea": "single leg cable kickback",
  abduccion: "abductor",
  abducciones: "abductor",
  abductores: "abductor",
  abductor: "abductor",
  aduccion: "adductor",
  aducciones: "adductor",
  aductores: "adductor",
  aductor: "adductor",
  gemelos: "calf raise",
  gemelo: "calf raise",
  pantorrillas: "calf raise",
  pantorrilla: "calf raise",
  "elevacion de talones": "calf raise",
  "elevaciones de talones": "calf raise",
  "elevacion de gemelos": "calf raise",
  "elevaciones de gemelos": "calf raise",
  "elevacion de pantorrillas": "calf raise",
  "swing con kettlebell": "kettlebell swing",
  swing: "swing",
  swings: "swing",
  // Core
  plancha: "plank",
  "plancha lateral": "side bridge",
  crunch: "crunch",
  crunches: "crunch",
  abdominales: "crunch",
  abdominal: "crunch",
  encogimiento: "crunch",
  "crunch inverso": "reverse crunch",
  "crunch invertido": "reverse crunch",
  "elevacion de piernas": "leg raise",
  "elevaciones de piernas": "leg raise",
  "elevacion de piernas colgado": "hanging leg raise",
  "elevaciones de piernas colgado": "hanging leg raise",
  "elevacion de rodillas": "knee raise",
  "rueda abdominal": "ab roller",
  "rodillo abdominal": "ab roller",
  "giro ruso": "russian twist",
  "giros rusos": "russian twist",
  "rotacion ruso": "russian twist",
  // Cardio
  cinta: "treadmill",
  caminadora: "treadmill",
  correr: "running",
  carrera: "running",
  trotar: "jogging",
  caminata: "walking",
  caminar: "walking",
  bicicleta: "bicycling",
  bici: "bicycling",
  spinning: "bicycling",
  eliptica: "elliptical",
  "remo ergometro": "rowing stationary",
  "maquina de remo": "rowing stationary",
  ergometro: "rowing stationary",
  escaladora: "stairmaster",
  "comba": "rope jumping",
  "saltar la comba": "rope jumping",
  "saltar la cuerda": "rope jumping",
  "saltos de tijera": "jumping jack",
  burpees: "burpee",
  escaladores: "mountain climber",
  // Modifiers
  inclinado: "incline",
  inclinada: "incline",
  inclinados: "incline",
  inclinadas: "incline",
  declinado: "decline",
  declinada: "decline",
  sentado: "seated",
  sentada: "seated",
  sentados: "seated",
  "de pie": "standing",
  parado: "standing",
  acostado: "lying",
  acostada: "lying",
  tumbado: "lying",
  tumbada: "lying",
  "boca abajo": "lying",
  "a una mano": "one arm",
  "a un brazo": "one arm",
  "una mano": "one arm",
  "un brazo": "one arm",
  unilateral: "one arm",
  "a una pierna": "single leg",
  "una pierna": "single leg",
  alterno: "alternate",
  alterna: "alternate",
  alternado: "alternate",
  alternas: "alternate",
  "agarre cerrado": "close",
  "agarre estrecho": "close",
  cerrado: "close",
  estrecho: "close",
  "agarre ancho": "wide",
  "agarre abierto": "wide",
  ancho: "wide",
  "agarre neutro": "neutral",
  neutro: "neutral",
  "agarre supino": "underhand",
  "agarre prono": "",
  supino: "underhand",
  frontal: "front",
  frontales: "front",
  lateral: "lateral",
  laterales: "lateral",
  posterior: "rear",
  posteriores: "rear",
  invertido: "reverse",
  invertida: "reverse",
  inverso: "reverse",
  inversa: "reverse",
  "tras nuca": "behind neck",
  "hacia atras": "rear",
  atras: "rear",
  "hacia delante": "",
  "hacia adelante": "",
  "por encima de la cabeza": "overhead",
  "sobre la cabeza": "overhead",
  "polea baja": "@cable",
  "polea alta": "@cable",
  colgado: "hanging",
  colgando: "hanging",
  cuerda: "rope @cable",
  "con cuerda": "rope @cable",
  banco: "bench",
  caminando: "walking",
  "al aire libre": "trail",
  exterior: "trail",
  estatica: "stationary",
  estatico: "stationary",
  "con salto": "jump",
  salto: "jump",
  saltos: "jump",
  // Muscles
  pecho: "chest",
  pectoral: "chest",
  pectorales: "chest",
  hombro: "shoulder",
  hombros: "shoulder",
  deltoides: "delt",
  espalda: "back",
  dorsal: "lat",
  dorsales: "lat",
  biceps: "bicep",
  triceps: "triceps",
  pierna: "leg",
  piernas: "leg",
  gluteo: "glute",
  gluteos: "glute",
  isquios: "hamstring",
  isquiotibiales: "hamstring",
  femoral: "hamstring",
  femorales: "hamstring",
  cuadriceps: "quadricep",
  cadera: "hip",
  oblicuos: "oblique",
  trapecio: "trap",
  trapecios: "trap",
  // Equipment
  maquina: "@machine",
  maquinas: "@machine",
  "en maquina": "@machine",
  "maquina smith": "@smith",
  smith: "@smith",
  multipower: "@smith",
  polea: "@cable",
  poleas: "@cable",
  cable: "@cable",
  cables: "@cable",
  mancuerna: "@dumbbell",
  mancuernas: "@dumbbell",
  barra: "@barbell",
  "barra z": "@ezbar",
  "barra ez": "@ezbar",
  kettlebell: "@kettlebell",
  kettlebells: "@kettlebell",
  "pesa rusa": "@kettlebell",
  "pesas rusas": "@kettlebell",
  banda: "@band",
  bandas: "@band",
  "banda elastica": "@band",
  "bandas elasticas": "@band",
  liga: "@band",
  ligas: "@band",
  "peso corporal": "@bodyweight",
  "sin peso": "@bodyweight",
  "sin material": "@bodyweight",
  "balon medicinal": "@ball",
  fitball: "@ball",
  "pelota suiza": "@ball",
};

/** Spanish filler words dropped before matching. */
const STOPWORDS = new Set([
  "de", "del", "la", "el", "los", "las", "con", "en", "a", "al", "y", "e", "o", "para", "por", "sobre", "un", "una",
  "agarre", "tipo", "estilo", "ejercicio", "variante", "variacion", "pesado", "ligero", "lento", "explosivo", "tempo",
  "pausa", "plano", "plana", "parcial", "completo", "libre", "clasico", "clasica", "basico", "pesas", "peso",
]);

const PHRASE_MAX_WORDS = Math.max(...Object.keys(PHRASES).map((k) => k.split(" ").length));

// ---------------------------------------------------------------------------
// English side: tokenizer shared by the translated query and the dataset names
// ---------------------------------------------------------------------------

/** English equipment words in dataset names (and their category). */
const NAME_EQUIPMENT: Record<string, Equipment> = {
  barbell: "barbell",
  ez: "ezbar",
  dumbbell: "dumbbell",
  db: "dumbbell",
  kettlebell: "kettlebell",
  cable: "cable",
  pulley: "cable",
  machine: "machine",
  leverage: "machine",
  lever: "machine",
  smith: "smith",
  band: "band",
  bodyweight: "bodyweight",
};

/** Words that carry no movement meaning. */
const NOISE = new Set([
  "with", "the", "a", "an", "on", "to", "of", "and", "from", "in", "version", "attachment", "grip", "medium", "bar",
  "style", "position", "your", "using", "weighted", "flat", "bent", "over", "legged", "ab",
]);

/** Posture and side modifiers: they matter, but less than the movement itself. */
const MODIFIERS = new Set([
  "seated", "lying", "alternate", "alternating", "two", "close", "wide", "neutral", "underhand", "hanging", "low",
  "high", "kneeling", "rope", "floor", "stationary", "chest", "lat", "onearm", "singleleg", "bench", "bicep", "overhead",
]);

/** Variant markers that are optional in a query but make a catalog entry a different exercise. */
const ENTRY_VARIANTS: Record<string, number> = { onearm: 1.5, singleleg: 1.5, bench: 1 };

/** Entry words that turn it into another movement: never matched unless the query has them too. */
const DISTINCT = new Set([
  "upright", "reverse", "hammer", "sumo", "jump", "decline", "incline", "overhead", "behind", "hack", "split",
  "singleleg", "zottman", "sissy", "pistol", "guillotine", "deficit", "stiff",
]);

/** Normalized English spellings: plural and hyphen variants collapse to one token. */
const CANONICAL: Record<string, string> = {
  flye: "fly",
  flie: "fly",
  romanian: "stiff",
  butt: "glute",
  crunche: "crunch",
  presse: "press",
  calve: "calf",
  bicep: "bicep",
  tricep: "triceps",
  pushdown: "pushdown",
  skullcrusher: "skullcrusher",
  lunge: "lunge",
  leg: "leg",
  chin: "chinup",
  deltoid: "delt",
  hamstring: "hamstring",
  glute: "glute",
  abductor: "abductor",
  adductor: "adductor",
  abduction: "abductor",
  adduction: "adductor",
  quadricep: "quadricep",
  quad: "quadricep",
  extension: "extension",
  raise: "raise",
  bicycling: "bicycling",
  bike: "bicycling",
  cycling: "bicycling",
};

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\b(pull|push|chin|step|sit)[\s-]?ups?\b/g, "$1up")
    .replace(/\b(single|one)[\s-]leg(ged)?\b/g, "singleleg")
    .replace(/\bone[\s-]arm(ed)?\b/g, "onearm")
    .replace(/\bskull[\s-]?crushers?\b/g, "skullcrusher")
    .replace(/\btriceps?\b/g, "triceps")
    .replace(/[^a-z0-9@]+/g, " ")
    .trim();
}

const stem = (token: string) => {
  const t = token.length > 3 && token.endsWith("s") && !token.endsWith("ss") && token !== "triceps" ? token.slice(0, -1) : token;
  return CANONICAL[t] ?? t;
};

interface Tokens {
  /** Token → weight (1 = movement word, 0.5 = modifier). */
  words: Map<string, number>;
  equipment: Set<Equipment>;
}

/**
 * Query side (`entry = false`): modifiers weigh 0.5. Entry side: variant markers
 * weigh 1, and qualifiers after " - " ("Bench Press - Medium Grip") weigh 0.5.
 */
function englishTokens(value: string, entry = false): Tokens {
  const words = new Map<string, number>();
  const equipment = new Set<Equipment>();
  // Qualifiers after " - " or in parentheses ("Bench Press - Medium Grip") weigh less.
  value.split(/\s+-\s+|\(/).forEach((part, partIndex) => {
    for (const raw of normalize(part).split(" ")) {
      if (!raw) continue;
      if (raw.startsWith("@")) {
        equipment.add(raw.slice(1) as Equipment);
        continue;
      }
      const token = stem(raw);
      const equip = NAME_EQUIPMENT[token];
      if (equip) {
        equipment.add(equip);
        continue;
      }
      if (NOISE.has(token)) continue;
      // Standing is the default posture: it barely distinguishes two entries.
      let w = token === "standing" ? 0.25 : MODIFIERS.has(token) ? 0.5 : 1;
      if (entry) w = ENTRY_VARIANTS[token] ?? w;
      if (partIndex > 0) w = Math.min(w, 0.5);
      words.set(token, Math.max(words.get(token) ?? 0, w));
    }
  });
  return { words, equipment };
}

/** Spanish (or English) name → English tokens, using the longest vocabulary phrase at each position. */
export function translateExerciseName(name: string): string {
  const words = normalize(name).split(" ").filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < words.length; ) {
    let matched = false;
    for (let n = Math.min(PHRASE_MAX_WORDS, words.length - i); n >= 1; n--) {
      const phrase = words.slice(i, i + n).join(" ");
      const translation = PHRASES[phrase];
      if (translation !== undefined) {
        if (translation) out.push(translation);
        i += n;
        matched = true;
        break;
      }
    }
    if (matched) continue;
    const word = words[i]!;
    if (!STOPWORDS.has(word)) out.push(word);
    i++;
  }
  return out.join(" ");
}

/** Equipment named in the exercise's free-text equipment field. */
function equipmentFromField(field: string | null | undefined): Set<Equipment> {
  if (!field) return new Set();
  const { equipment } = englishTokens(translateExerciseName(field));
  const n = normalize(field);
  if (/\b(ninguno|ninguna|sin equipo|nada)\b/.test(n)) equipment.add("bodyweight");
  return equipment;
}

// ---------------------------------------------------------------------------
// Compatibility rules
// ---------------------------------------------------------------------------

const MUSCLES: Record<MuscleGroup, readonly string[]> = {
  chest: ["chest"],
  back: ["lats", "middle back", "lower back", "traps"],
  shoulders: ["shoulders", "traps"],
  biceps: ["biceps", "forearms"],
  triceps: ["triceps"],
  legs: ["quadriceps", "hamstrings", "calves", "glutes", "adductors", "abductors"],
  glutes: ["glutes", "hamstrings", "quadriceps", "abductors", "adductors"],
  core: ["abdominals", "lower back"],
  cardio: [],
};

/** Dataset equipment of an entry, from its `equipment` field and its name. */
function entryEquipment(entry: GuideCatalogEntry, nameEquipment: Set<Equipment>): Set<Equipment> {
  const set = new Set(nameEquipment);
  switch (entry.equipment) {
    case "barbell":
      set.add("barbell");
      break;
    case "e-z curl bar":
      set.add("ezbar");
      break;
    case "dumbbell":
      set.add("dumbbell");
      break;
    case "kettlebells":
      set.add("kettlebell");
      break;
    case "cable":
      set.add("cable");
      break;
    case "machine":
      set.add("machine");
      break;
    case "bands":
      set.add("band");
      break;
    case "body only":
      set.add("bodyweight");
      break;
    case "medicine ball":
    case "exercise ball":
      set.add("ball");
      break;
  }
  if (set.has("smith")) set.add("machine");
  return set;
}

/** An EZ bar is a barbell for matching purposes. */
const family = (e: Equipment): Equipment => (e === "ezbar" ? "barbell" : e);

const NAMED_GEAR: ReadonlySet<Equipment> = new Set(["barbell", "ezbar", "dumbbell", "kettlebell", "cable", "band"]);

const NEAR: readonly [Equipment, Equipment][] = [
  ["dumbbell", "kettlebell"],
  ["cable", "machine"],
];

/** +0.15 same equipment (+0.12 same family), 0 unknown or interchangeable, −0.3 different equipment. */
function equipmentScore(wanted: Set<Equipment>, entry: Set<Equipment>, entryKnown: boolean): number {
  if (wanted.size === 0 || !entryKnown || entry.size === 0) return 0;
  // A smith machine is its own thing: only match it when asked for.
  if (entry.has("smith") !== wanted.has("smith")) return -0.3;
  for (const w of wanted) if (entry.has(w)) return 0.15;
  const entryFamilies = new Set([...entry].map(family));
  for (const w of wanted) if (entryFamilies.has(family(w))) return 0.12;
  for (const w of wanted) for (const e of entry) if (NEAR.some(([a, b]) => (a === w && b === e) || (a === e && b === w))) return 0;
  return -0.3;
}

/** Weighted share of `of` whose tokens also appear in `other`. */
function coverage(of: Map<string, number>, other: Map<string, number>): number {
  let total = 0;
  let hit = 0;
  for (const [token, w] of of) {
    total += w;
    if (other.has(token)) hit += w;
  }
  return total ? hit / total : 0;
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

export function scoreGuideCandidate(input: GuideMatchInput, entry: GuideCatalogEntry, query = buildQuery(input)): number {
  if (entry.images.length === 0) return 0;
  const category = entry.category ?? "strength";
  if (input.type === "cardio" || input.muscleGroup === "cardio") {
    if (category !== "cardio") return 0;
  } else {
    if (category === "cardio" || (category === "stretching" && !query.words.has("stretch"))) return 0;
    const allowed = MUSCLES[input.muscleGroup];
    if (!entry.primaryMuscles.some((m) => allowed.includes(m))) return 0;
  }
  if (query.words.size === 0) return 0;

  const name = englishTokens(entry.name, true);
  if (name.words.size === 0) return 0;
  for (const token of name.words.keys()) if (DISTINCT.has(token) && !query.words.has(token)) return 0;
  const recall = coverage(query.words, name.words);
  if (recall < MIN_RECALL) return 0;
  const precision = coverage(name.words, query.words);

  const equipment = entryEquipment(entry, name.equipment);
  const entryKnown = entry.equipment !== null && entry.equipment !== "other";
  const categoryPenalty = ["strongman", "olympic weightlifting", "plyometrics"].includes(category) ? 0.1 : 0;
  // "other" entries (sleds, plates, rings…) are unlikely when free weights, a cable or a band are named.
  const otherPenalty = !entryKnown && [...query.equipment].some((e) => NAMED_GEAR.has(e)) ? 0.1 : 0;
  return 0.6 * recall + 0.4 * precision + equipmentScore(query.equipment, equipment, entryKnown) - categoryPenalty - otherPenalty;
}

function buildQuery(input: GuideMatchInput): Tokens {
  const { words, equipment: named } = englishTokens(translateExerciseName(input.name));
  const field = equipmentFromField(input.equipment);
  // Equipment written in the name wins over the free-text field, except a bar on a cable
  // station ("Extensión de tríceps con barra", equipment "Polea"): that bar is an attachment.
  const onCable = field.has("cable") && [...named].every((e) => e === "barbell");
  const equipment = named.size && !onCable ? named : field;
  // A triceps extension on a cable that is not overhead is a pushdown.
  if (equipment.has("cable") && words.has("triceps") && words.has("extension") && !words.has("overhead")) {
    words.delete("extension");
    words.set("pushdown", 1);
  }
  return { words, equipment };
}

/** Best confident catalog entry for the exercise, or null. Deterministic. */
export function matchExerciseGuide(input: GuideMatchInput, catalog: readonly GuideCatalogEntry[]): GuideMatch | null {
  const query = buildQuery(input);
  let best: GuideMatch | null = null;
  for (const entry of catalog) {
    const score = scoreGuideCandidate(input, entry, query);
    if (score < GUIDE_MATCH_THRESHOLD) continue;
    if (
      !best ||
      score > best.score + 1e-9 ||
      (Math.abs(score - best.score) <= 1e-9 && (entry.name.length < best.entry.name.length || (entry.name.length === best.entry.name.length && entry.id < best.entry.id)))
    ) {
      best = { entry, score };
    }
  }
  return best;
}
