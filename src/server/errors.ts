import { z } from "zod";
import { RoutineEditError } from "@/domain/routineEdit";

/** An error whose message is safe (and meant) to show to the athlete, in Spanish. */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserFacingError";
  }
}

/** Spanish names (with article) of the fields people type, for validation messages. */
const FIELD_LABELS: Record<string, string> = {
  weightKg: "el peso",
  reps: "las repeticiones",
  rpe: "el esfuerzo",
  sets: "las series",
  targetSets: "las series",
  repMin: "el mínimo de repeticiones",
  repMax: "el máximo de repeticiones",
  durationMin: "la duración",
  distanceKm: "la distancia",
  speedKmh: "la velocidad",
  inclinePct: "la inclinación",
  incrementKg: "el incremento de peso",
  name: "el nombre",
  title: "el título",
  description: "la descripción",
  note: "la nota",
  notes: "las notas",
  date: "la fecha",
  measuredOn: "la fecha",
  time: "la hora",
  dayOfWeek: "el día",
  days: "los días",
  exercises: "los ejercicios",
  heightCm: "la estatura",
  birthYear: "el año de nacimiento",
  trainingDays: "los días de entrenamiento",
  daysPerWeek: "los días por semana",
  sessionMinutes: "el tiempo por sesión",
  instructions: "las instrucciones",
  tips: "los consejos",
  commonMistakes: "los errores comunes",
  weeks: "las semanas",
  equipment: "el equipo",
  categoryId: "la categoría",
};

const GENERIC_INVALID = "Revisa los valores ingresados.";

/** Number in the UI style (decimal comma). */
const plain = (n: unknown) => (typeof n === "number" || typeof n === "bigint" ? String(n).replace(".", ",") : String(n));

/** The label of the innermost named field of the issue (array positions are skipped), or null. */
function fieldLabel(path: readonly PropertyKey[]): string | null {
  for (let i = path.length - 1; i >= 0; i--) {
    const key = path[i];
    if (typeof key === "string") return FIELD_LABELS[key] ?? null;
  }
  return null;
}

/**
 * A friendly Spanish sentence for a validation issue: the field's name and what is wrong
 * with it ("Revisa las repeticiones: deben ser como máximo 300."), never the technical
 * path or the schema's wording. Unknown fields get a generic message.
 */
export function friendlyValidationMessage(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return GENERIC_INVALID;
  const label = fieldLabel(issue.path);
  if (!label) return GENERIC_INVALID;
  const detail = (() => {
    switch (issue.code) {
      case "too_big":
        if (issue.origin === "string") return `puede tener hasta ${plain(issue.maximum)} caracteres`;
        if (issue.origin === "array" || issue.origin === "set") return `puede tener hasta ${plain(issue.maximum)} elementos`;
        return `el máximo es ${plain(issue.maximum)}`;
      case "too_small":
        if (issue.origin === "string") return Number(issue.minimum) <= 1 ? "no puede quedar en blanco" : `necesita al menos ${plain(issue.minimum)} caracteres`;
        if (issue.origin === "array" || issue.origin === "set") return `necesita al menos ${plain(issue.minimum)}`;
        return `el mínimo es ${plain(issue.minimum)}`;
      default:
        return "el valor no es válido";
    }
  })();
  return `Revisa ${label}: ${detail}.`;
}

/** Converts any thrown value into a Spanish message suitable for the UI. */
export function toUserMessage(error: unknown): string {
  if (error instanceof UserFacingError || error instanceof RoutineEditError) return error.message;
  if (error instanceof z.ZodError) return friendlyValidationMessage(error);
  console.error(error);
  return "Algo salió mal. Inténtalo de nuevo.";
}

/**
 * For coach tool results: the user-facing message, plus the field path of a validation
 * error so the model can fix its own call (the coach never shows tool output verbatim).
 */
export function toToolErrorMessage(error: unknown): string {
  const message = toUserMessage(error);
  if (!(error instanceof z.ZodError)) return message;
  const issue = error.issues[0];
  return issue?.path.length ? `${message} (campo: ${issue.path.join(".")}; ${issue.message})` : message;
}

/**
 * True for a Postgres unique violation (SQLSTATE 23505). drizzle-orm wraps driver errors
 * in DrizzleQueryError, so the code may sit on the error itself or on its `cause`.
 */
export function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: unknown; cause?: { code?: unknown } } | null;
  return typeof e === "object" && e !== null && (e.code === "23505" || e.cause?.code === "23505");
}
