/**
 * Cost-aware model routing for the AI coach (pure, no framework).
 *
 * Every member of a gym talks to the coach, so most turns must run on the cheap,
 * fast model ("fast" tier, Claude Haiku by default) and only the turns where a
 * mistake is expensive go to the stronger model ("smart" tier, Claude Sonnet by
 * default). Rules, checked in this order (the first match wins):
 *
 * 1. `mode` "fast" / "smart" forces that tier (COACH_MODEL_MODE).
 * 2. onboarding: the automatic first message after the questionnaire (designs the
 *    first personalized routine).
 * 3. previous_failure: the user's previous turn failed (refusal, error, empty reply
 *    or hit the tool-iteration cap), so the retry of the conversation goes smart.
 * 4. user_correction: the user says the previous answer was wrong ("no entendiste",
 *    "eso está mal", "te equivocaste", "mejor explícame"). "¿Está mal + infinitive?"
 *    is a question, not a correction. "eso no" / "otra vez lo mismo" / a bare "mal"
 *    only count at the start of the message ("hice otra vez sentadilla", "eso no lo
 *    sabía" and "mal día hoy" stay fast).
 * 5. health_risk: pain, injury, illness or medical words, matched by stem so every
 *    conjugation counts (dolor / doler / doliendo / dolorido, duele, me hice daño,
 *    tirón, desgarro, me torcí, pinchazo, mareo / me mareé, fiebre, corazón, lesión,
 *    hernia, operación, embarazo, esteroides, …). Muscle soreness ("agujetas") is not one.
 * 6. routine_design: creating, redesigning or editing a routine / plan / program,
 *    periodization, or swapping / adding / removing exercises:
 *    - always: periodización, mesociclo, dividir / división, split, armar / diseñar,
 *      "N semanas", "N días a/por la semana";
 *    - a routine topic word (rutina, plan, programa, ciclo, descarga) together with an
 *      action (crear, cambiar, modificar, ajustar, rehacer, editar, nueva, …);
 *    - "una / otra rutina / un plan" together with a request verb ("dame otra rutina",
 *      "quiero un plan"), unless the message logs a past session ("hoy hice una rutina");
 *    - swapping exercises: cambiar / reemplazar / sustituir / quitar + "ejercicio(s)",
 *      "cámbiame X por Y", "en vez de" / "en su lugar" (not when logging the past);
 *    - adding or removing exercises: añade / agrega / mete / saca / quita / pon with a
 *      routine word or a day ("quita las dominadas del martes"), or "quítame las …".
 *    Plain questions about the current routine ("¿qué me toca hoy en mi rutina?",
 *    "¿qué peso me recomiendas en mi rutina?", "¿cómo voy esta semana?") stay fast.
 * 7. complex_message: long (> 500 characters) or multi-question (3+ "?") messages.
 * 8. follow_up: the previous turn ran smart (recently) for onboarding, routine design
 *    or a health topic, and this message is only a confirmation ("sí, créala", "dale",
 *    "perfecto") that usually triggers the tool calls the smart model just proposed
 *    (e.g. create_routine). A follow_up never enables another follow_up.
 * 9. Everything else is fast ("routine"): logging sets, quick questions, motivation,
 *    what's today, how to do an exercise.
 *
 * Matching is case- and accent-insensitive.
 */

export const COACH_TIERS = ["fast", "smart"] as const;
export type CoachTier = (typeof COACH_TIERS)[number];

export const COACH_MODEL_MODES = ["auto", "fast", "smart"] as const;
export type CoachModelMode = (typeof COACH_MODEL_MODES)[number];

export type CoachRouteReason =
  | "forced_fast"
  | "forced_smart"
  | "onboarding"
  | "previous_failure"
  | "user_correction"
  | "health_risk"
  | "routine_design"
  | "complex_message"
  | "follow_up"
  | "routine";

export interface CoachRouteInput {
  message: string;
  /** The automatic message sent right after the onboarding questionnaire. */
  isOnboardingStart?: boolean;
  /** Consecutive failed turns just before this one (0 = the last turn was fine). */
  recentFailures?: number;
  /** Tier of the user's previous turn when it was recent (null = none / too old). */
  previousTier?: CoachTier | null;
  /** Route reason recorded for that previous turn ("escalation_*" for a retry). */
  previousReason?: string | null;
  mode?: CoachModelMode;
}

export interface CoachRoute {
  tier: CoachTier;
  reason: CoachRouteReason;
}

/** Sent once, automatically, by the coach page right after the onboarding questionnaire. */
export const COACH_ONBOARDING_MESSAGE =
  "Acabo de completar mi cuestionario. Analiza mi perfil, explícame mis guías y créame la rutina.";

export const LONG_MESSAGE_CHARS = 500;
export const MULTI_QUESTION_COUNT = 3;
const FOLLOW_UP_MAX_CHARS = 80;

/** Lowercase, without accents/diacritics, with collapsed whitespace. */
export function normalizeForRouting(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const words = (list: string[]) => new RegExp(`\\b(?:${list.join("|")})\\b`);

const CORRECTION = words([
  "no (?:me )?entendiste",
  "no (?:me )?entiendes",
  "no me estas entendiendo",
  // Not the question "¿está mal + infinitive / si / que …?" ("¿está mal descansar 3 minutos?").
  "esta mal(?! (?:\\w*(?:ar|er|ir)(?:me|te|se|lo|la|los|las|nos)?|si|que)\\b)",
  "estas mal",
  "lo hiciste mal",
  "te equivocaste",
  "te equivocas",
  "te has equivocado",
  "mejor explicame",
  "explicamelo mejor",
  "explicame mejor",
  "no es eso",
  "no era eso",
  "eso no es lo que",
  "no tiene sentido",
  "no te pedi",
  "no te he pedido",
  "incorrecto",
  "equivocado",
]);
/** Ambiguous phrases that only signal a correction at the start of the message. */
const CORRECTION_AT_START =
  /^(?:eso no(?! (?:lo )?sabia)|otra vez(?: (?:lo mismo|mal|no|igual|la misma|el mismo)\b|[ .!?]*$)|de nuevo mal|mal[ .!]*$|no,? no\b)/;

/** Stems, so every conjugation counts ("doliendo", "doler", "dolorido", "me mareé", "me torcí"). */
const HEALTH = words([
  "dol(?:or\\w*|er|erme|iendo|ia\\w*|io|id[oa]s?)",
  "duel[ae]\\w*",
  "adolorid[oa]s?",
  "dano",
  "lesion\\w*",
  "lastim\\w*",
  "molestias?",
  "me molesta",
  "tiron\\w*",
  "desgarr\\w*",
  "rotura\\w*",
  "torc\\w*",
  "pinchazos?",
  "punzad\\w*",
  "mare\\w*",
  "desmay\\w*",
  "me (?:siento|encuentro) mal",
  "fiebre",
  "enferm[oa]s?",
  "enfermedad\\w*",
  "gripe",
  "resfriad[oa]s?",
  "hernias?",
  "operacion(?:es)?",
  "operad[oa]",
  "me operaron",
  "cirugias?",
  "embarazo",
  "embarazada",
  "lactancia",
  "postparto",
  "posparto",
  "fractura\\w*",
  "esguince\\w*",
  "menisco\\w*",
  "ligamento\\w*",
  "tendon\\w*",
  "tendinitis",
  "contractura\\w*",
  "inflamad[oa]s?",
  "inflamacion",
  "hinchad[oa]s?",
  "entumecid[oa]s?",
  "hormigueo",
  "ciatica",
  "lumbalgia",
  "artritis",
  "artrosis",
  "corazon",
  "cardiac[oa]s?",
  "infarto",
  "arritmias?",
  "hipertension",
  "presion (?:alta|arterial)",
  "taquicardia",
  "palpitaciones",
  "diabetes",
  "asma",
  "esteroides",
  "anaboli\\w*",
  "testosterona",
  "medicos?",
  "medicamentos?",
  "medicacion",
  "fisio(?:terapeuta)?",
  "rehabilitacion",
]);

const ROUTINE_ALWAYS = words([
  "periodizacion",
  "periodizar",
  "mesociclos?",
  "dividir",
  "division",
  "split",
  "arma(?:r|me|rme)?",
  "disena(?:r|me|rme)?",
  "\\d+ semanas",
  "\\d+ (?:dias|veces) (?:a|por) (?:la )?semana",
]);
/** Swapping an exercise without the word "ejercicio" ("en vez de sentadilla quiero hacer prensa"). */
const SUBSTITUTE = words(["en (?:vez|lugar) de", "en su lugar", "sustitut\\w*"]);
/** Past-tense logging ("hoy hice una rutina de pierna", "hice cinta en vez de bici"): not design. */
const PAST_LOG = words(["hice", "hicimos", "termine", "complete", "entrene", "corri"]);
const ROUTINE_TOPIC = words(["rutinas?", "plan(?:es)?", "programas?", "programacion", "ciclos?", "descarga"]);
const ROUTINE_ACTION = words([
  "crea(?:r|me|rme)?",
  "creala",
  "hazme",
  "rehaz\\w*",
  "rehacer",
  "cambia(?:r|me|rla|rlo)?",
  "modifica\\w*",
  "ajusta\\w*",
  "edita\\w*",
  "reorganiza\\w*",
  "mejora(?:r|la|rla)?",
  "personaliza\\w*",
  "adapta(?:r|la|rla|me)?",
  "actualiza\\w*",
  "reinicia\\w*",
  "empezar de (?:nuevo|cero)",
  "cambios?",
  "nuevas?",
  "nuevos?",
  "propon\\w*",
  "sugiere\\w*",
]);
/** "una / otra rutina" only counts together with a request verb ("dame otra rutina"). */
const ROUTINE_REQUEST = /\b(?:una|otra|nueva|un|otro|nuevo) (?:rutina|plan|programa)\b/;
const REQUEST_VERB = words([
  "hazme",
  "haz",
  "crea(?:r|me|rme|la|lo)?",
  "quiero",
  "quisiera",
  "necesito",
  "dame",
  "propon\\w*",
  "disena\\w*",
  "arma(?:r|me|rme)?",
  "prepara(?:r|me|rme)?",
  "recomienda(?:me)?",
  "sugiere(?:me)?",
  "puedes",
  "podrias",
]);
/** Adding / removing exercises: counts with a routine word or a day ("quita las dominadas del martes"). */
const EDIT_VERB = words([
  "anade\\w*",
  "agrega\\w*",
  "mete(?:r|me|le|las|los)?",
  "saca(?:r|me|le)?",
  "quita(?:r|me|le)?",
  "pon(?:me|le|er)?",
]);
const EDIT_TARGET = words([
  "rutinas?",
  "plan(?:es)?",
  "programas?",
  "dias?",
  "lunes",
  "martes",
  "miercoles",
  "jueves",
  "viernes",
  "sabados?",
  "domingos?",
]);
/** "quítame las dominadas", "saca el press": an imperative removal of something specific. */
const REMOVE_EXERCISE = /\b(?:quita|quitame|saca|sacame)\b (?:\w+ )?(?:el|la|los|las|ese|esa|esos|esas)\b/;
const SWAP_VERB = "(?:cambia|cambiar|cambiame|reemplaza|reemplazar|reemplazame|sustituye|sustituir|sustituyeme|quita|quitar|quitame)";
const SWAP_EXERCISE = new RegExp(
  `\\b${SWAP_VERB}\\b.*\\bejercicios?\\b|\\bejercicios?\\b.*\\b${SWAP_VERB}\\b|` +
    // "cámbiame X por Y" (not "por favor", "¿por qué?", "por semana", …)
    `\\b${SWAP_VERB}\\b \\w+(?: \\w+){0,4} por (?!(?:favor|que|donde|semana|dias?|mes)\\b)`,
);

/** Pure confirmations only: the whole message is made of these words ("sí, créala", "dale, perfecto"). */
const CONFIRMATION_WORDS =
  "(?:si|ok|okay|dale|vale|claro|perfecto|correcto|exacto|de acuerdo|adelante|hazlo|me parece bien|creala|crealo|aplicalo|aplicala|guardala|guardalo|porfa|por favor)";
const FOLLOW_UP = new RegExp(`^[¡ ]*${CONFIRMATION_WORDS}(?:[ ,!.]+${CONFIRMATION_WORDS})*[ !.]*$`);
/**
 * Smart turns whose proposal a confirmation usually executes. Never follow_up itself, so a
 * chain of short replies does not keep a whole session on the smart model.
 */
const FOLLOW_UP_AFTER: ReadonlySet<string> = new Set<CoachRouteReason>(["onboarding", "routine_design", "health_risk"]);

function isRoutineDesign(text: string): boolean {
  if (ROUTINE_ALWAYS.test(text) || SWAP_EXERCISE.test(text) || REMOVE_EXERCISE.test(text)) return true;
  const pastLog = PAST_LOG.test(text);
  if (!pastLog && SUBSTITUTE.test(text)) return true;
  if (!pastLog && ROUTINE_REQUEST.test(text) && REQUEST_VERB.test(text)) return true;
  if (EDIT_VERB.test(text) && EDIT_TARGET.test(text)) return true;
  return ROUTINE_TOPIC.test(text) && ROUTINE_ACTION.test(text);
}

/** Picks the model tier for one coach turn. See the module comment for the rules. */
export function routeCoachTurn(input: CoachRouteInput): CoachRoute {
  const mode = input.mode ?? "auto";
  if (mode === "fast") return { tier: "fast", reason: "forced_fast" };
  if (mode === "smart") return { tier: "smart", reason: "forced_smart" };

  const text = normalizeForRouting(input.message);
  if (input.isOnboardingStart) return { tier: "smart", reason: "onboarding" };
  if ((input.recentFailures ?? 0) > 0) return { tier: "smart", reason: "previous_failure" };
  if (CORRECTION.test(text) || CORRECTION_AT_START.test(text)) return { tier: "smart", reason: "user_correction" };
  if (HEALTH.test(text)) return { tier: "smart", reason: "health_risk" };
  if (isRoutineDesign(text)) return { tier: "smart", reason: "routine_design" };
  const questions = (input.message.match(/\?/g) ?? []).length;
  if (input.message.trim().length > LONG_MESSAGE_CHARS || questions >= MULTI_QUESTION_COUNT) {
    return { tier: "smart", reason: "complex_message" };
  }
  if (
    input.previousTier === "smart" &&
    FOLLOW_UP_AFTER.has(input.previousReason ?? "") &&
    text.length <= FOLLOW_UP_MAX_CHARS &&
    FOLLOW_UP.test(text)
  ) {
    return { tier: "smart", reason: "follow_up" };
  }
  return { tier: "fast", reason: "routine" };
}

/** Parses COACH_MODEL_MODE; anything unknown falls back to "auto". */
export function parseCoachModelMode(value: string | undefined): CoachModelMode {
  const v = value?.trim().toLowerCase();
  return (COACH_MODEL_MODES as readonly string[]).includes(v ?? "") ? (v as CoachModelMode) : "auto";
}
