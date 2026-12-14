/**
 * Input schemas shared by server actions (manual UI) and AI tools. Services parse
 * their input with these, so both entry points get exactly the same validation.
 */
import { CARDIO_TYPES } from "@/domain/cardio";
import { z } from "zod";
import {
  ACTIVITY_LEVELS,
  EQUIPMENT_ACCESS,
  EQUIPMENT_ITEMS,
  EXERCISE_TYPES,
  EXPERIENCE_LEVELS,
  FOCUS_AREAS,
  GOALS,
  MOTIVATIONS,
  MUSCLE_GROUPS,
  SEXES,
} from "@/domain/types";
import { GUIDE_IMAGE_PATH_RE, GUIDE_REF_RE, imagesBelongToRef } from "@/domain/exerciseGuide";
import { CHALLENGE_WEEK_OPTIONS, INVITE_NOTE_MAX } from "@/domain/together";
import { isRealDate, MAX_BACKDATE_DAYS, MAX_HOLD_SECONDS, MAX_REPS, MAX_SET_WEIGHT_KG } from "@/domain/logRules";

z.config(z.locales.es());

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa el formato AAAA-MM-DD");
/** A date that exists in the calendar (2026-02-31 is rejected). */
const realDate = dateString.refine(isRealDate, "Esa fecha no existe. Revisa el día y el mes.");
const rpe = z.number().min(1).max(10).nullable().optional().describe("Rate of perceived exertion 1-10 (optional)");
const exerciseId = z.uuid().describe("Exercise id (uuid) from list_exercises / find_exercise");

// How-to guide fields, shared by create_exercise and update_exercise_guide.
const guideLine = z.string().trim().min(3).max(300);
const guideFields = {
  guideRef: z
    .string()
    .trim()
    .max(120)
    .regex(GUIDE_REF_RE, "Id de free-exercise-db no válido")
    .nullable()
    .optional()
    .describe("free-exercise-db id from find_exercise_guide, e.g. 'Barbell_Squat'"),
  guideImages: z
    .array(z.string().trim().regex(GUIDE_IMAGE_PATH_RE, "Ruta de imagen no válida (formato 'Id/0.jpg')"))
    .max(4)
    .nullable()
    .optional()
    .describe("Image paths exactly as returned by find_exercise_guide, start position first, e.g. ['Barbell_Squat/0.jpg', 'Barbell_Squat/1.jpg']. Never full URLs."),
  instructions: z
    .array(guideLine)
    .min(1)
    .max(8)
    .nullable()
    .optional()
    .describe("3-6 concise step-by-step instructions in Spanish (tú), in order"),
  tips: z.array(guideLine).max(5).nullable().optional().describe("2-3 key technique tips in Spanish"),
  commonMistakes: z.array(guideLine).max(5).nullable().optional().describe("2-3 common mistakes to avoid, in Spanish"),
};

const imagesMatchRef = (v: { guideRef?: string | null; guideImages?: string[] | null }) =>
  !v.guideImages?.length || imagesBelongToRef(v.guideRef, v.guideImages);
const imagesMatchRefError = {
  message: "Las imágenes deben pertenecer a la misma entrada de free-exercise-db (guideRef)",
  path: ["guideImages"],
};

export const createExerciseSchema = z
  .object({
    name: z.string().trim().min(2).max(80).describe("Exercise name in Spanish, e.g. 'Press de banca'"),
    type: z.enum(EXERCISE_TYPES),
    muscleGroup: z.enum(MUSCLE_GROUPS).describe("Primary muscle group; cardio exercises use 'cardio'"),
    equipment: z.string().trim().max(60).optional(),
    repMin: z.number().int().min(1).max(100).optional().describe("Bottom of the rep range (default 8)"),
    repMax: z.number().int().min(1).max(100).optional().describe("Top of the rep range (default 12)"),
    targetSets: z.number().int().min(1).max(10).optional().describe("Working sets per session (default 3)"),
    incrementKg: z
      .number()
      .min(0)
      .max(20)
      .optional()
      .describe("Weight jump when progressing (default 2.5; 1 for small muscles)"),
    cardioType: z
      .enum(CARDIO_TYPES)
      .optional()
      .describe("Cardio only: machine or activity (default: inferred from the name). Only 'treadmill' tracks speed and incline"),
    notes: z.string().trim().max(500).optional(),
    ...guideFields,
  })
  .refine((v) => v.repMin === undefined || v.repMax === undefined || v.repMin <= v.repMax, {
    message: "El mínimo de repeticiones no puede superar el máximo",
    path: ["repMin"],
  })
  .refine(imagesMatchRef, imagesMatchRefError);
export type CreateExerciseInput = z.input<typeof createExerciseSchema>;

/** Sets or replaces the how-to guide of an exercise. Omitted fields stay as they are; null clears a field. */
export const updateExerciseGuideSchema = z
  .object({
    exerciseId,
    ...guideFields,
    confirmGlobalEdit: z
      .boolean()
      .optional()
      .describe(
        "Shared library exercises only (admins): true only after the admin explicitly confirmed, in this conversation, changing the guide every member sees",
      ),
  })
  .refine((v) => v.guideRef === undefined || v.guideImages === undefined || imagesMatchRef(v), imagesMatchRefError);
export type UpdateExerciseGuideInput = z.input<typeof updateExerciseGuideSchema>;

// Admin panel: the shared exercise library and its categories.
const adminLines = (max: number) => z.array(z.string().trim().min(2).max(300)).max(max);
const mediaId = z.uuid().nullable();

/**
 * A library exercise as the admin form saves it (create and edit). Bounds match create_exercise.
 * Lists are complete (an empty list clears them); `mediaId` / `posterMediaId` null = the generic
 * illustration / no cover.
 */
export const adminExerciseSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    categoryId: z.uuid({ message: "Elige una categoría." }),
    type: z.enum(EXERCISE_TYPES),
    cardioType: z.enum(CARDIO_TYPES).nullable().optional(),
    equipment: z.string().trim().max(60).default(""),
    repMin: z.number().int().min(1).max(100),
    repMax: z.number().int().min(1).max(100),
    targetSets: z.number().int().min(1).max(10),
    incrementKg: z.number().min(0).max(20),
    notes: z.string().trim().max(500).default(""),
    instructions: adminLines(12).default([]),
    tips: adminLines(8).default([]),
    commonMistakes: adminLines(8).default([]),
    mediaId: mediaId.default(null),
    posterMediaId: mediaId.default(null),
  })
  .refine((v) => v.repMin <= v.repMax, {
    message: "El mínimo de repeticiones no puede superar el máximo",
    path: ["repMin"],
  });
export type AdminExerciseInput = z.input<typeof adminExerciseSchema>;

const categoryName = z.string().trim().min(2).max(40);
export const categoryInputSchema = z.object({ name: categoryName, muscleGroup: z.enum(MUSCLE_GROUPS) });
export const categoryRenameSchema = z.object({ id: z.uuid(), name: categoryName });

export const strengthEntrySchema = z.object({
  exerciseId,
  sets: z
    .array(
      z.object({
        weightKg: z.number().min(0).max(MAX_SET_WEIGHT_KG).describe("Load in kg; 0 for bodyweight"),
        reps: z
          .number()
          .int()
          .min(1)
          .max(MAX_HOLD_SECONDS)
          .describe(`Reps (max ${MAX_REPS}); seconds for timed holds such as the plank (max ${MAX_HOLD_SECONDS})`),
        rpe,
      }),
    )
    .min(1)
    .max(30),
});

export const cardioEntrySchema = z.object({
  exerciseId,
  durationMin: z.number().positive().max(600),
  speedKmh: z.number().min(0).max(40).default(0),
  inclinePct: z.number().min(0).max(40).default(0),
  distanceKm: z.number().min(0).max(300).nullable().optional(),
  rpe,
});

export const logWorkoutSchema = z
  .object({
    performedOn: realDate.optional().describe(`Date YYYY-MM-DD within the last ${MAX_BACKDATE_DAYS} days; defaults to today`),
    title: z.string().trim().max(80).optional(),
    notes: z.string().trim().max(1000).optional(),
    strength: z.array(strengthEntrySchema).max(30).default([]),
    cardio: z.array(cardioEntrySchema).max(10).default([]),
  })
  .refine((v) => v.strength.length + v.cardio.length > 0, {
    message: "Registra al menos un ejercicio",
    path: ["strength"],
  });
export type LogWorkoutInput = z.input<typeof logWorkoutSchema>;

/**
 * Guided training mode: one finished exercise. The first call (no workoutId) creates
 * the session's workout (dated today); later calls append to that same workout.
 */
export const sessionExerciseSchema = z
  .object({
    workoutId: z.uuid().nullable().optional().describe("Workout of the session; omit on the first exercise"),
    title: z.string().trim().max(80).optional().describe("Workout title, used when the workout is created"),
    /** Client id of the session: a retried first save finds its workout instead of creating another. */
    clientSessionId: z.uuid().optional(),
    /** Date the session was trained on (the workout's date when it is created); defaults to today. */
    performedOn: realDate.optional(),
    /** One key per strength set (or one for the cardio entry): entries already saved are skipped. */
    entryKeys: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
    strength: strengthEntrySchema.optional(),
    cardio: cardioEntrySchema.optional(),
  })
  .refine((v) => (v.strength ? 1 : 0) + (v.cardio ? 1 : 0) === 1, {
    message: "Registra un ejercicio de fuerza o uno de cardio",
    path: ["strength"],
  })
  .refine((v) => !v.entryKeys || v.entryKeys.length === (v.strength ? v.strength.sets.length : 1), {
    message: "Cada serie necesita su clave",
    path: ["entryKeys"],
  })
  .refine((v) => !v.entryKeys || new Set(v.entryKeys).size === v.entryKeys.length, {
    message: "Las claves de las series no pueden repetirse",
    path: ["entryKeys"],
  });
export type SessionExerciseInput = z.input<typeof sessionExerciseSchema>;

/**
 * Guided training mode: corrections to sets already saved in the session's workout, by their
 * client keys ("<exercise index>:<ordinal>"). Idempotent: a key that is gone is ignored.
 */
const entryKey = z.string().trim().min(1).max(40);
export const reviseSessionSetsSchema = z
  .object({
    workoutId: z.uuid(),
    edits: z
      .array(
        z.object({
          key: entryKey,
          weightKg: z.number().min(0).max(MAX_SET_WEIGHT_KG),
          reps: z.number().int().min(1).max(MAX_HOLD_SECONDS),
          rpe,
        }),
      )
      .max(30)
      .default([]),
    deletes: z.array(entryKey).max(30).default([]),
  })
  .refine((v) => v.edits.length + v.deletes.length > 0, { message: "No hay cambios que guardar", path: ["edits"] });
export type ReviseSessionSetsInput = z.input<typeof reviseSessionSetsSchema>;

export const finishSessionSchema = z.object({
  workoutId: z.uuid(),
  notes: z.string().trim().max(1000).optional().describe("¿Cómo te sentiste? (optional)"),
});
export type FinishSessionInput = z.input<typeof finishSessionSchema>;

// Body / onboarding fields shared by the profile update and the onboarding questionnaire.
const birthYear = z
  .number()
  .int()
  .min(1900)
  .max(new Date().getFullYear() - 12)
  .describe("Year of birth, e.g. 1990");
const sex = z.enum(SEXES).describe("Biological sex; used only for energy and body-fat formulas");
const heightCm = z.number().min(100).max(250).describe("Height in cm");
const bodyweightKg = z.number().min(20).max(400);
const bodyFatPct = z.number().min(3).max(70).describe("Body fat % (optional, only if measured)");
const activityLevel = z.enum(ACTIVITY_LEVELS).describe("Daily activity outside training");
const trainingDays = z
  .array(z.number().int().min(1).max(7))
  .min(1)
  .max(7)
  .refine((days) => new Set(days).size === days.length, "Cada día debe aparecer una vez")
  .describe("ISO weekdays the athlete can train: 1 = Monday … 7 = Sunday");
const sessionMinutes = z.number().int().min(20).max(180).describe("Minutes available per session");
const equipmentAccess = z.enum(EQUIPMENT_ACCESS);
const injuries = z.string().trim().max(1000).describe("Injuries or limitations, free text");
const uniqueValues = <T extends string>(values: readonly T[]) => new Set(values).size === values.length;
const motivations = z
  .array(z.enum(MOTIVATIONS))
  .max(MOTIVATIONS.length)
  .refine(uniqueValues, "Cada motivación debe aparecer una vez")
  .describe("What motivates the athlete (used only for the coach's tone)");
const focusAreas = z
  .array(z.enum(FOCUS_AREAS))
  .max(FOCUS_AREAS.length)
  .refine(uniqueValues, "Cada área debe aparecer una vez")
  .describe("Body areas to prioritize; 'full_body' means no specific priority and replaces the others");
const targetWeightKg = bodyweightKg.describe("Target bodyweight in kg (optional)");
const goals = z
  .array(z.enum(GOALS))
  .min(1, "Elige al menos un objetivo")
  .max(GOALS.length)
  .refine(uniqueValues, "Cada objetivo debe aparecer una vez")
  .describe(
    "Every goal the athlete wants (1-5). The primary goal (profile.goal) is derived from it: recomposition, or fat_loss + hypertrophy → recomposition; fat_loss → fat_loss; hypertrophy → hypertrophy; strength → strength; general only when alone",
  );
const equipment = z
  .array(z.enum(EQUIPMENT_ITEMS))
  .min(1)
  .max(EQUIPMENT_ITEMS.length)
  .refine(uniqueValues, "Cada material debe aparecer una vez")
  .describe("Equipment available; 'full_gym' implies everything. equipmentAccess is derived from it");

export const updateProfileSchema = z.object({
  name: z.string().trim().max(60).optional(),
  goals: goals.optional(),
  goal: z
    .enum(GOALS)
    .optional()
    .describe("Legacy single goal. Prefer goals; sent alone it replaces the list with just this goal (ignored when goals is sent)"),
  experience: z.enum(EXPERIENCE_LEVELS).optional(),
  bodyweightKg: bodyweightKg.nullable().optional(),
  daysPerWeek: z
    .number()
    .int()
    .min(1)
    .max(7)
    .optional()
    .describe("Prefer trainingDays; daysPerWeek is derived from it when both are known"),
  birthYear: birthYear.nullable().optional(),
  sex: sex.nullable().optional(),
  heightCm: heightCm.nullable().optional(),
  bodyFatPct: bodyFatPct.nullable().optional(),
  activityLevel: activityLevel.nullable().optional(),
  trainingDays: trainingDays.nullable().optional(),
  sessionMinutes: sessionMinutes.nullable().optional(),
  equipmentAccess: equipmentAccess
    .nullable()
    .optional()
    .describe("Legacy single access level. Prefer `equipment`; it is derived from it when both are sent"),
  equipment: equipment.nullable().optional(),
  motivations: motivations.nullable().optional(),
  focusAreas: focusAreas.nullable().optional(),
  targetWeightKg: targetWeightKg.nullable().optional(),
  injuries: injuries.nullable().optional(),
  coachNotes: z.string().max(5000).optional().describe("Replaces ALL coach notes. Prefer appendCoachNote."),
  appendCoachNote: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .optional()
    .describe("Adds one dated line to the coach notes (injuries, preferences, observations)"),
});
export type UpdateProfileInput = z.input<typeof updateProfileSchema>;

/**
 * First-run questionnaire. Name, body fat, target weight, motivations, focus areas and
 * injuries are optional (an omitted name keeps the saved one). Equipment comes either as
 * the `equipment` multi-select (preferred) or as the legacy `equipmentAccess` level, and
 * goals as the `goals` multi-select (preferred) or the legacy single `goal`.
 */
export const onboardingSchema = z
  .object({
    name: z.string().trim().max(60).optional(),
    birthYear,
    sex,
    heightCm,
    bodyweightKg,
    bodyFatPct: bodyFatPct.nullable().optional(),
    targetWeightKg: targetWeightKg.nullable().optional(),
    activityLevel,
    goals: goals.optional(),
    goal: z.enum(GOALS).optional(),
    experience: z.enum(EXPERIENCE_LEVELS),
    motivations: motivations.optional().default([]),
    focusAreas: focusAreas.optional().default([]),
    trainingDays,
    sessionMinutes,
    equipment: equipment.optional(),
    equipmentAccess: equipmentAccess.optional(),
    injuries: injuries.optional().default(""),
  })
  .refine((v) => v.equipment !== undefined || v.equipmentAccess !== undefined, {
    message: "Elige el material que tienes",
    path: ["equipment"],
  })
  .refine((v) => v.goals !== undefined || v.goal !== undefined, {
    message: "Elige al menos un objetivo",
    path: ["goals"],
  });
export type OnboardingInput = z.input<typeof onboardingSchema>;

export const routineExerciseSchema = z
  .object({
    exerciseId,
    sets: z.number().int().min(1).max(10),
    repMin: z.number().int().min(1).max(100),
    repMax: z.number().int().min(1).max(100),
  })
  .refine((v) => v.repMin <= v.repMax, { message: "repMin debe ser ≤ repMax", path: ["repMin"] });

export const createRoutineSchema = z.object({
  name: z.string().trim().min(2).max(80),
  activate: z.boolean().default(true).describe("Make it the active routine (only one can be active)"),
  days: z
    .array(
      z.object({
        dayOfWeek: z.number().int().min(1).max(7).describe("ISO day: 1 = Monday … 7 = Sunday"),
        title: z.string().trim().min(1).max(60),
        exercises: z.array(routineExerciseSchema).min(1).max(15),
      }),
    )
    .min(1)
    .max(7)
    .refine((days) => new Set(days.map((d) => d.dayOfWeek)).size === days.length, "Cada día debe aparecer una vez"),
});
export type CreateRoutineInput = z.input<typeof createRoutineSchema>;

const dayOfWeek = z.number().int().min(1).max(7).describe("ISO day: 1 = Monday … 7 = Sunday");
const dayExercises = z
  .array(routineExerciseSchema)
  .min(1, "Un día necesita al menos un ejercicio")
  .max(15)
  .refine((list) => new Set(list.map((e) => e.exerciseId)).size === list.length, "Cada ejercicio debe aparecer una vez en el día");

/**
 * Saves one edited day of the active routine (the routine row, its id and its
 * mesocycle stay the same). `routineId` guards against saving over a routine that
 * was replaced while the editor was open.
 */
export const saveRoutineDaySchema = z.object({
  routineId: z.uuid().optional().describe("Active routine id the edit was based on"),
  dayOfWeek,
  title: z.string().trim().min(1, "Ponle un nombre al día").max(60),
  exercises: dayExercises,
});
export type SaveRoutineDayInput = z.input<typeof saveRoutineDaySchema>;

export const ROUTINE_EDIT_OPERATIONS = ["replace", "remove", "add", "move", "update", "rename"] as const;

/** One edit of a day of the active routine (coach tool). */
export const editRoutineSchema = z
  .object({
    dayOfWeek,
    operation: z
      .enum(ROUTINE_EDIT_OPERATIONS)
      .describe(
        "replace: swap exerciseId for newExerciseId (keeps sets/rep range unless given). remove: drop exerciseId (a day keeps at least one). add: add newExerciseId (defaults to its own rep range/target sets) at position or at the end. move: move exerciseId to position. update: change sets/repMin/repMax of exerciseId. rename: set the day title.",
      ),
    exerciseId: exerciseId.optional().describe("Exercise already in that day (replace, remove, move, update)"),
    newExerciseId: exerciseId.optional().describe("Exercise to put in the day (replace, add)"),
    position: z.number().int().min(1).max(15).optional().describe("1-based position in the day (add, move)"),
    sets: z.number().int().min(1).max(10).optional(),
    repMin: z.number().int().min(1).max(100).optional(),
    repMax: z.number().int().min(1).max(100).optional(),
    title: z.string().trim().min(1).max(60).optional().describe("New day title (rename)"),
  })
  .superRefine((v, ctx) => {
    const need = (field: "exerciseId" | "newExerciseId" | "position" | "title") => {
      if (v[field] === undefined) ctx.addIssue({ code: "custom", message: `${field} es obligatorio para ${v.operation}`, path: [field] });
    };
    if (["replace", "remove", "move", "update"].includes(v.operation)) need("exerciseId");
    if (v.operation === "replace" || v.operation === "add") need("newExerciseId");
    if (v.operation === "move") need("position");
    if (v.operation === "rename") need("title");
    if (v.operation === "update" && v.sets === undefined && v.repMin === undefined && v.repMax === undefined) {
      ctx.addIssue({ code: "custom", message: "Indica sets, repMin o repMax", path: ["sets"] });
    }
    if (v.repMin !== undefined && v.repMax !== undefined && v.repMin > v.repMax) {
      ctx.addIssue({ code: "custom", message: "repMin debe ser ≤ repMax", path: ["repMin"] });
    }
  });
export type EditRoutineInput = z.input<typeof editRoutineSchema>;

/** Today-only exercise list for the guided player (replacements/skips not saved to the routine). */
export const trainingDayOverrideSchema = dayExercises;

/** Manual weigh-in ("Registrar peso" and the coach's log_body_weight). */
export const logBodyWeightSchema = z.object({
  weightKg: bodyweightKg.describe("Bodyweight in kg, e.g. 81.4"),
  measuredOn: dateString.optional().describe("Date of the weigh-in (YYYY-MM-DD); defaults to today"),
});
export type LogBodyWeightInput = z.input<typeof logBodyWeightSchema>;

/** Corrects a weigh-in of the history (Cuerpo): its weight and date. */
export const updateBodyWeightSchema = z.object({
  id: z.uuid(),
  weightKg: bodyweightKg,
  measuredOn: realDate,
});
export type UpdateBodyWeightInput = z.input<typeof updateBodyWeightSchema>;

// ---------------------------------------------------------------------------
// Trainers (templates and routines for members). Sets and rep ranges only: never weights.
// ---------------------------------------------------------------------------

export const routineDaysSchema = z
  .array(
    z.object({
      dayOfWeek,
      title: z.string().trim().min(1, "Ponle un nombre al día").max(60),
      exercises: dayExercises,
    }),
  )
  .min(1, "Agrega al menos un día")
  .max(7)
  .refine((days) => new Set(days.map((d) => d.dayOfWeek)).size === days.length, "Cada día debe aparecer una vez");

export const trainerTemplateSchema = z.object({
  name: z.string().trim().min(2, "Ponle un nombre a la plantilla").max(80),
  description: z.string().trim().max(500).default(""),
  level: z.enum(EXPERIENCE_LEVELS),
  goal: z.enum(GOALS),
  shared: z.boolean().default(false),
  days: routineDaysSchema,
});
export type TrainerTemplateInput = z.input<typeof trainerTemplateSchema>;

export const trainerRoutineSchema = z.object({
  tntMemberId: z.string().trim().min(1).max(120),
  name: z.string().trim().min(2, "Ponle un nombre a la rutina").max(80),
  days: routineDaysSchema,
  templateId: z.uuid().nullable().optional(),
  /** The member's active routine this proposal adjusts ("Editar rutina"). */
  adjustsRoutineId: z.uuid().nullable().optional(),
});
export type TrainerRoutineInput = z.input<typeof trainerRoutineSchema>;

/**
 * A session invite ("Entrenar juntos"). Date and time are only shape-checked here: the
 * service validates them against the server clock (validateInviteSchedule) so every
 * reason gets its own Spanish message.
 */
export const trainingInviteSchema = z
  .object({
    date: z.string().trim().max(10).describe("Local session date, YYYY-MM-DD"),
    time: z.string().trim().max(5).describe("Local session time, HH:MM (24 h)"),
    note: z.string().trim().max(INVITE_NOTE_MAX, `La nota no puede superar ${INVITE_NOTE_MAX} caracteres`).optional(),
  })
  .strict();
export type TrainingInviteInput = z.input<typeof trainingInviteSchema>;

export const inviteAnswerSchema = z.enum(["accept", "decline"]);
export type InviteAnswer = z.infer<typeof inviteAnswerSchema>;

/** A consistency challenge ("Entrenar juntos"): how many ISO weeks both keep their plan. */
export const challengeSchema = z
  .object({
    weeks: z
      .number()
      .int()
      .refine((w) => (CHALLENGE_WEEK_OPTIONS as readonly number[]).includes(w), "Elige 2 o 4 semanas"),
  })
  .strict();
export type ChallengeInput = z.input<typeof challengeSchema>;
