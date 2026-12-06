import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  ACTIVITY_LEVELS,
  EQUIPMENT_ACCESS,
  EXERCISE_TYPES,
  EXPERIENCE_LEVELS,
  GOALS,
  MUSCLE_GROUPS,
  SEXES,
} from "../domain/types";

export const goalEnum = pgEnum("goal", GOALS);
export const experienceEnum = pgEnum("experience", EXPERIENCE_LEVELS);
export const exerciseTypeEnum = pgEnum("exercise_type", EXERCISE_TYPES);
export const muscleGroupEnum = pgEnum("muscle_group", MUSCLE_GROUPS);
export const createdByEnum = pgEnum("created_by", ["seed", "manual", "ai"]);
export const chatRoleEnum = pgEnum("chat_role", ["user", "assistant"]);
export const sexEnum = pgEnum("sex", SEXES);
export const activityLevelEnum = pgEnum("activity_level", ACTIVITY_LEVELS);
export const equipmentAccessEnum = pgEnum("equipment_access", EQUIPMENT_ACCESS);

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const num = (name: string, precision: number, scale: number) => numeric(name, { precision, scale, mode: "number" });

/** Single-row table with the athlete's profile and the coach's free-form notes. */
export const athleteProfile = pgTable("athlete_profile", {
  id: id(),
  name: text("name").notNull().default(""),
  goal: goalEnum("goal").notNull().default("general"),
  experience: experienceEnum("experience").notNull().default("beginner"),
  bodyweightKg: num("bodyweight_kg", 5, 2),
  /** Kept equal to `trainingDays.length` when training days are set. */
  daysPerWeek: integer("days_per_week").notNull().default(3),
  coachNotes: text("coach_notes").notNull().default(""),
  // Onboarding questionnaire (all nullable: existing rows predate it).
  birthYear: integer("birth_year"),
  /** Used only by the energy / body-fat formulas. */
  sex: sexEnum("sex"),
  heightCm: num("height_cm", 4, 1),
  bodyFatPct: num("body_fat_pct", 4, 1),
  activityLevel: activityLevelEnum("activity_level"),
  /** ISO weekdays (1 = Monday … 7 = Sunday), sorted, unique. */
  trainingDays: integer("training_days").array(),
  sessionMinutes: integer("session_minutes"),
  equipmentAccess: equipmentAccessEnum("equipment_access"),
  injuries: text("injuries"),
  // Onboarding v2 (nullable; text[] validated by the zod schemas, see domain/types.ts).
  /** MOTIVATIONS values; the coach uses them for tone. */
  motivations: text("motivations").array(),
  /** FOCUS_AREAS values; `full_body` is exclusive. */
  focusAreas: text("focus_areas").array(),
  targetWeightKg: num("target_weight_kg", 5, 2),
  /** EQUIPMENT_ITEMS values. `equipment_access` is derived from it (domain/equipment.ts). */
  equipment: text("equipment").array(),
  onboardingCompletedAt: timestamp("onboarding_completed_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const exercises = pgTable("exercises", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  type: exerciseTypeEnum("type").notNull(),
  muscleGroup: muscleGroupEnum("muscle_group").notNull(),
  equipment: text("equipment").notNull().default(""),
  repMin: integer("rep_min").notNull().default(8),
  repMax: integer("rep_max").notNull().default(12),
  targetSets: integer("target_sets").notNull().default(3),
  incrementKg: num("increment_kg", 5, 2).notNull().default(2.5),
  notes: text("notes").notNull().default(""),
  createdBy: createdByEnum("created_by").notNull().default("manual"),
  archived: boolean("archived").notNull().default(false),
  // How-to guide (all nullable; NULL = not set, so the seed can backfill safely).
  /** free-exercise-db entry id, e.g. "Barbell_Squat". */
  guideRef: text("guide_ref"),
  /** Image paths relative to the dataset's exercises/ folder, e.g. "Barbell_Squat/0.jpg" (start, end). */
  guideImages: text("guide_images").array(),
  /** Spanish step-by-step instructions. */
  instructions: text("instructions").array(),
  tips: text("tips").array(),
  commonMistakes: text("common_mistakes").array(),
  createdAt: createdAt(),
});

export const workouts = pgTable(
  "workouts",
  {
    id: id(),
    performedOn: date("performed_on", { mode: "string" }).notNull(),
    title: text("title").notNull().default(""),
    notes: text("notes").notNull().default(""),
    createdAt: createdAt(),
  },
  (t) => [index("workouts_performed_on_idx").on(t.performedOn)],
);

export const strengthSets = pgTable(
  "strength_sets",
  {
    id: id(),
    workoutId: uuid("workout_id")
      .notNull()
      .references(() => workouts.id, { onDelete: "cascade" }),
    exerciseId: uuid("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "restrict" }),
    setNumber: integer("set_number").notNull(),
    weightKg: num("weight_kg", 6, 2).notNull(),
    reps: integer("reps").notNull(),
    rpe: num("rpe", 3, 1),
    /** Transaction time of the log that wrote it: one guided session appends several logs to one workout. */
    loggedAt: timestamp("logged_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("strength_sets_exercise_idx").on(t.exerciseId), index("strength_sets_workout_idx").on(t.workoutId)],
);

export const cardioLogs = pgTable(
  "cardio_logs",
  {
    id: id(),
    workoutId: uuid("workout_id")
      .notNull()
      .references(() => workouts.id, { onDelete: "cascade" }),
    exerciseId: uuid("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "restrict" }),
    durationMin: num("duration_min", 6, 2).notNull(),
    speedKmh: num("speed_kmh", 5, 2).notNull().default(0),
    inclinePct: num("incline_pct", 4, 1).notNull().default(0),
    distanceKm: num("distance_km", 6, 2),
    rpe: num("rpe", 3, 1),
    /** See strength_sets.logged_at. */
    loggedAt: timestamp("logged_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("cardio_logs_exercise_idx").on(t.exerciseId), index("cardio_logs_workout_idx").on(t.workoutId)],
);

export const achievements = pgTable("achievements", {
  id: id(),
  code: text("code").notNull().unique(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  xp: integer("xp").notNull().default(0),
  exerciseId: uuid("exercise_id").references(() => exercises.id, { onDelete: "set null" }),
  /** Workout that unlocked it; undoing that workout revokes the achievement. */
  workoutId: uuid("workout_id").references(() => workouts.id, { onDelete: "cascade" }),
  unlockedAt: timestamp("unlocked_at", { withTimezone: true }).notNull().defaultNow(),
});

export interface RoutineExercise {
  exerciseId: string;
  sets: number;
  repMin: number;
  repMax: number;
}

export interface RoutineDay {
  /** ISO day of week: 1 = Monday … 7 = Sunday. */
  dayOfWeek: number;
  title: string;
  exercises: RoutineExercise[];
}

export const routines = pgTable(
  "routines",
  {
    id: id(),
    name: text("name").notNull(),
    active: boolean("active").notNull().default(false),
    days: jsonb("days").$type<RoutineDay[]>().notNull().default(sql`'[]'::jsonb`),
    /** Monday the current 4-week mesocycle started (set when the cycle is restarted). NULL = derive from created_at. */
    cycleStartDate: date("cycle_start_date", { mode: "string" }),
    createdAt: createdAt(),
  },
  // At most one active routine.
  (t) => [uniqueIndex("routines_one_active_idx").on(t.active).where(sql`${t.active}`)],
);

export const chatMessages = pgTable("chat_messages", {
  id: id(),
  role: chatRoleEnum("role").notNull(),
  content: text("content").notNull(),
  createdAt: createdAt(),
});

export type AthleteProfileRow = typeof athleteProfile.$inferSelect;
export type ExerciseRow = typeof exercises.$inferSelect;
export type WorkoutRow = typeof workouts.$inferSelect;
export type AchievementRow = typeof achievements.$inferSelect;
export type RoutineRow = typeof routines.$inferSelect;
export type ChatMessageRow = typeof chatMessages.$inferSelect;
