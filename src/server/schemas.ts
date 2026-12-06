/**
 * Input schemas shared by server actions (manual UI) and AI tools. Services parse
 * their input with these, so both entry points get exactly the same validation.
 */
import { z } from "zod";
import {
  ACTIVITY_LEVELS,
  EQUIPMENT_ACCESS,
  EXERCISE_TYPES,
  EXPERIENCE_LEVELS,
  GOALS,
  MUSCLE_GROUPS,
  SEXES,
} from "@/domain/types";
import { GUIDE_IMAGE_PATH_RE, GUIDE_REF_RE, imagesBelongToRef } from "@/domain/exerciseGuide";

z.config(z.locales.es());

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa el formato AAAA-MM-DD");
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
  })
  .refine((v) => v.guideRef === undefined || v.guideImages === undefined || imagesMatchRef(v), imagesMatchRefError);
export type UpdateExerciseGuideInput = z.input<typeof updateExerciseGuideSchema>;

export const strengthEntrySchema = z.object({
  exerciseId,
  sets: z
    .array(
      z.object({
        weightKg: z.number().min(0).max(1000).describe("Load in kg; 0 for bodyweight"),
        reps: z.number().int().min(1).max(300),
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
    performedOn: dateString.optional().describe("Date YYYY-MM-DD; defaults to today"),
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

export const updateProfileSchema = z.object({
  name: z.string().trim().max(60).optional(),
  goal: z.enum(GOALS).optional(),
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
  equipmentAccess: equipmentAccess.nullable().optional(),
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

/** First-run questionnaire. Everything except body fat and injuries is required. */
export const onboardingSchema = z.object({
  name: z.string().trim().min(1, "Dinos cómo te llamas").max(60),
  birthYear,
  sex,
  heightCm,
  bodyweightKg,
  bodyFatPct: bodyFatPct.nullable().optional(),
  activityLevel,
  goal: z.enum(GOALS),
  experience: z.enum(EXPERIENCE_LEVELS),
  trainingDays,
  sessionMinutes,
  equipmentAccess,
  injuries: injuries.optional().default(""),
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
