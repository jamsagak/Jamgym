import { sql } from "drizzle-orm";
import type { AdapterAccountType } from "next-auth/adapters";
import {
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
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
import { CARDIO_TYPES } from "../domain/cardio";
import type { CoachTier } from "../domain/coachRouting";
import type { HealthDataType, HealthTypeSummary } from "../domain/health";
import type { ActivityVisibility } from "../domain/privacy";
import type { CoachAccess } from "../domain/coachEntitlement";
import type { TntMembershipSnapshot } from "../domain/tntMembership";

/** How one Claude attempt of a coach turn ended (coach_usage_events.outcome). */
export type CoachAttemptOutcome = "ok" | "empty" | "refusal" | "max_iterations" | "truncated" | "error" | "unavailable";

export const goalEnum = pgEnum("goal", GOALS);
export const experienceEnum = pgEnum("experience", EXPERIENCE_LEVELS);
export const exerciseTypeEnum = pgEnum("exercise_type", EXERCISE_TYPES);
export const muscleGroupEnum = pgEnum("muscle_group", MUSCLE_GROUPS);
export const createdByEnum = pgEnum("created_by", ["seed", "manual", "ai"]);
/** Cardio machine / activity (domain/cardio.ts): only the treadmill prescribes speed and incline. */
export const cardioTypeEnum = pgEnum("cardio_type", CARDIO_TYPES);
export const chatRoleEnum = pgEnum("chat_role", ["user", "assistant"]);
export const sexEnum = pgEnum("sex", SEXES);
export const activityLevelEnum = pgEnum("activity_level", ACTIVITY_LEVELS);
export const equipmentAccessEnum = pgEnum("equipment_access", EQUIPMENT_ACCESS);
/** Where a workout / cardio log came from: logged in the app or imported from Google Health (watch). */
export const activitySourceEnum = pgEnum("activity_source", ["app", "google_health"]);
/** Where a body measurement came from: typed by the user or imported from Google Health. */
export const measurementSourceEnum = pgEnum("measurement_source", ["manual", "google_health"]);
export const healthConnectionStatusEnum = pgEnum("health_connection_status", ["connected", "reconnect"]);

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const num = (name: string, precision: number, scale: number) => numeric(name, { precision, scale, mode: "number" });
/** Binary data (Postgres bytea; postgres-js reads and writes Buffers). */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

// ---------------------------------------------------------------------------
// People and authentication (Auth.js Drizzle adapter tables + invitations)
// ---------------------------------------------------------------------------

/**
 * App users (Auth.js "users"). The migration that introduced multi-user created one
 * `is_owner` row and assigned every existing row to it; the first ADMIN_EMAILS person
 * who signs in with Google claims it (src/server/users/service.ts).
 */
export const users = pgTable(
  "users",
  {
    id: id(),
    name: text("name"),
    email: text("email").unique(),
    emailVerified: timestamp("email_verified", { withTimezone: true, mode: "date" }),
    image: text("image"),
    /** The original single-user owner (password fallback signs in as this user). At most one. */
    isOwner: boolean("is_owner").notNull().default(false),
    /**
     * Legacy flag, kept in sync with `coach_access` for rollbacks. Read the entitlement
     * through domain/coachEntitlement.ts (users.coach_access), never this column.
     */
    coachDisabled: boolean("coach_disabled").notNull().default(false),
    /** Coach entitlement: "enabled" | "disabled" | "plan" (future paid add-on). See domain/coachEntitlement.ts. */
    coachAccess: text("coach_access").$type<CoachAccess>().notNull().default("enabled"),
    /**
     * Public handle for friends (lowercase, 3–20 of [a-z0-9_.], see domain/username.ts).
     * NULL only until the person's next request (assigned by server/social/usernames.ts).
     */
    username: text("username"),
    /** Last time the person chose their username (NULL = never: the first change is free). */
    usernameChangedAt: timestamp("username_changed_at", { withTimezone: true }),
    /** Secret of the personal "add me as a friend" link (/amigos/agregar/<token>); rotatable. */
    friendInviteToken: text("friend_invite_token").unique(),
    /**
     * Start of the current coach conversation ("Nueva conversación"): the chat screen and
     * the coach's context only use messages from then on. NULL = the whole stored history.
     */
    coachConversationStartedAt: timestamp("coach_conversation_started_at", { withTimezone: true }),
    /** Last time the gym visits were asked to TNT (src/server/attendance): at most one sync per 10 minutes. */
    visitsSyncedAt: timestamp("visits_synced_at", { withTimezone: true }),
    /**
     * App date of the last visits sync TNT answered: the next one asks from a week before it.
     * NULL = never imported, so the first sync asks for the whole 400 days (even when the
     * /acceso welcome already recorded today's visit).
     */
    visitsSyncedThrough: date("visits_synced_through", { mode: "string" }),
    /**
     * Last finished month (`2026-11`) whose monthly ranking wins were already checked for this
     * person (src/server/together/ranking.ts): Juntos checks each month once, not on every load.
     */
    rankingCheckedMonth: text("ranking_checked_month"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("users_one_owner_idx")
      .on(t.isOwner)
      .where(sql`${t.isOwner}`),
    uniqueIndex("users_username_lower_idx").on(sql`lower(${t.username})`),
  ],
);

/** OAuth accounts linked to a user (Auth.js). Provider tokens are NOT kept here: see oauth_tokens. */
export const accounts = pgTable(
  "accounts",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").$type<AdapterAccountType>().notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (t) => [primaryKey({ columns: [t.provider, t.providerAccountId] }), index("accounts_user_idx").on(t.userId)],
);

/** Auth.js database sessions (unused while the app uses JWT sessions; kept for the adapter contract). */
export const sessions = pgTable("sessions", {
  sessionToken: text("session_token").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expires: timestamp("expires", { withTimezone: true, mode: "date" }).notNull(),
});

export const verificationTokens = pgTable(
  "verification_tokens",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { withTimezone: true, mode: "date" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.identifier, t.token] })],
);

/** Emails allowed to sign in with Google (besides ADMIN_EMAILS). Stored lowercased. */
export const invites = pgTable("invites", {
  id: id(),
  email: text("email").notNull().unique(),
  invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
});

/**
 * Per-user OAuth tokens for extra scopes (e.g. a future Google Health sync), encrypted
 * at rest with AES-256-GCM (src/lib/crypto.ts). One row per user and provider.
 */
export const oauthTokens = pgTable(
  "oauth_tokens",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    /** Space-separated granted scopes. */
    scope: text("scope").notNull().default(""),
    accessTokenEnc: text("access_token_enc"),
    refreshTokenEnc: text("refresh_token_enc"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.provider] })],
);

/** Owner column of every per-person table. */
const ownedBy = () =>
  uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" });

// ---------------------------------------------------------------------------
// Training data (every row belongs to one user)
// ---------------------------------------------------------------------------

/** One row per user: the athlete's profile and the coach's free-form notes. */
export const athleteProfile = pgTable("athlete_profile", {
  id: id(),
  userId: ownedBy().unique(),
  name: text("name").notNull().default(""),
  /** PRIMARY goal, derived from `goals` (domain/goals.ts resolvePrimaryGoal). Every formula uses it. */
  goal: goalEnum("goal").notNull().default("general"),
  /**
   * Every chosen goal (GOALS values, 1–5, canonical order; text[] validated by zod).
   * NULL on rows that predate it: read through goalsOf(), which falls back to [goal].
   */
  goals: text("goals").array(),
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

/** What an uploaded exercise demo is (domain/exerciseMedia.ts). */
export const EXERCISE_MEDIA_KINDS = ["image", "gif", "video"] as const;
export type ExerciseMediaKindColumn = (typeof EXERCISE_MEDIA_KINDS)[number];

/**
 * Exercise demos uploaded by admins (a photo, a GIF or a video), stored as files on the media
 * disk (MEDIA_DIR, server/media/storage.ts) and served publicly by /api/media/<id>. The file
 * name is generated by the server ("<id>.<ext>"), never taken from the upload. Files never
 * change: a new demo is a new row.
 */
export const exerciseMedia = pgTable(
  "exercise_media",
  {
    id: id(),
    kind: text("kind").$type<ExerciseMediaKindColumn>().notNull(),
    mime: text("mime").notNull(),
    bytes: integer("bytes").notNull(),
    fileName: text("file_name").notNull(),
    width: integer("width"),
    height: integer("height"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    check("exercise_media_kind", sql`${t.kind} in ('image', 'gif', 'video')`),
    uniqueIndex("exercise_media_file_name_idx").on(t.fileName),
  ],
);

/**
 * Categories of the exercise library (how /ejercicios groups it). Each one has a base
 * `muscle_group` (the stats / XP key): an exercise placed in it takes that muscle group.
 * The nine defaults (`is_default`, one per muscle group) are the fallback of exercises
 * without a category and are never archived. Deleting a category archives it.
 */
export const exerciseCategories = pgTable(
  "exercise_categories",
  {
    id: id(),
    name: text("name").notNull(),
    muscleGroup: muscleGroupEnum("muscle_group").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isDefault: boolean("is_default").notNull().default(false),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("exercise_categories_name_idx")
      .on(sql`lower(${t.name})`)
      .where(sql`${t.archivedAt} is null`),
    uniqueIndex("exercise_categories_default_idx")
      .on(t.muscleGroup)
      .where(sql`${t.isDefault}`),
  ],
);

/**
 * Exercise library: the shared seed catalog (`owner_user_id` NULL) plus exercises a
 * user or the coach created for that user. Queries return global + own.
 */
export const exercises = pgTable(
  "exercises",
  {
    id: id(),
    /** NULL = global library (seed). */
    ownerUserId: uuid("owner_user_id").references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    type: exerciseTypeEnum("type").notNull(),
    muscleGroup: muscleGroupEnum("muscle_group").notNull(),
    equipment: text("equipment").notNull().default(""),
    repMin: integer("rep_min").notNull().default(8),
    repMax: integer("rep_max").notNull().default(12),
    targetSets: integer("target_sets").notNull().default(3),
    incrementKg: num("increment_kg", 5, 2).notNull().default(2.5),
    /** Cardio only (NULL for strength, and for rows the app infers from the name: see cardioTypeOf). */
    cardioType: cardioTypeEnum("cardio_type"),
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
    /** Library category (NULL: the default category of `muscle_group`). */
    categoryId: uuid("category_id").references(() => exerciseCategories.id, { onDelete: "set null" }),
    /** Custom demo (photo, GIF or video) uploaded by an admin; wins over the guide images. */
    mediaId: uuid("media_id").references(() => exerciseMedia.id, { onDelete: "restrict" }),
    /** Optional cover image of a video demo (thumbnails never load the video). */
    posterMediaId: uuid("poster_media_id").references(() => exerciseMedia.id, { onDelete: "restrict" }),
    /** Last edit from the admin panel: the seed never backfills guide fields of these rows. */
    adminEditedAt: timestamp("admin_edited_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  // Slugs are unique within the global library and within each user's own exercises.
  (t) => [
    uniqueIndex("exercises_global_slug_idx")
      .on(t.slug)
      .where(sql`${t.ownerUserId} is null`),
    uniqueIndex("exercises_owner_slug_idx")
      .on(t.ownerUserId, t.slug)
      .where(sql`${t.ownerUserId} is not null`),
  ],
);

export const workouts = pgTable(
  "workouts",
  {
    id: id(),
    userId: ownedBy(),
    performedOn: date("performed_on", { mode: "string" }).notNull(),
    title: text("title").notNull().default(""),
    notes: text("notes").notNull().default(""),
    source: activitySourceEnum("source").notNull().default("app"),
    /**
     * Google Health data point id of the imported session (source google_health), or of a
     * watch session linked to this app workout instead of being imported (source app).
     */
    externalId: text("external_id"),
    /**
     * Id the client gave the guided session (or the manual form submission) that created it:
     * a retried request finds this workout instead of creating a second one.
     */
    clientSessionId: uuid("client_session_id"),
    /**
     * Logged during a planned deload week of the routine active at the time. Progression skips
     * these sessions, also after switching routines (the new routine has another cycle).
     */
    deload: boolean("deload").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    index("workouts_performed_on_idx").on(t.performedOn),
    index("workouts_user_date_idx").on(t.userId, t.performedOn),
    // Re-syncing never duplicates a session (NULLs are distinct: app workouts are unaffected).
    uniqueIndex("workouts_user_source_external_idx").on(t.userId, t.source, t.externalId),
    // A retried first save of a session never creates a second workout (NULLs are distinct).
    uniqueIndex("workouts_user_client_session_idx").on(t.userId, t.clientSessionId),
  ],
);

/**
 * strength_sets / cardio_logs have no user_id: they belong to the user of their workout
 * (FK cascade) and every query joins `workouts` to scope by user. Not denormalized, so
 * a set can never disagree with its workout about who owns it.
 */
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
    /** Client key of the set in its guided session ("<exercise index>:<set ordinal>"): retries skip it. */
    clientKey: text("client_key"),
  },
  (t) => [
    index("strength_sets_exercise_idx").on(t.exerciseId),
    index("strength_sets_workout_idx").on(t.workoutId),
    uniqueIndex("strength_sets_workout_client_key_idx").on(t.workoutId, t.clientKey),
  ],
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
    /** Average heart rate (bpm) when the watch recorded it. */
    avgHeartRate: integer("avg_heart_rate"),
    source: activitySourceEnum("source").notNull().default("app"),
    /** Google Health data point id: imported (source google_health) or linked to this app log (source app). */
    externalId: text("external_id"),
    /** See strength_sets.logged_at. Imported logs use the session's end time. */
    loggedAt: timestamp("logged_at", { withTimezone: true }).notNull().defaultNow(),
    /** See strength_sets.client_key ("<exercise index>:cardio"). */
    clientKey: text("client_key"),
  },
  (t) => [
    index("cardio_logs_exercise_idx").on(t.exerciseId),
    index("cardio_logs_workout_idx").on(t.workoutId),
    // Per user through the workout (cardio_logs has no user_id); the service also checks per user.
    uniqueIndex("cardio_logs_workout_external_idx").on(t.workoutId, t.externalId),
    uniqueIndex("cardio_logs_workout_client_key_idx").on(t.workoutId, t.clientKey),
  ],
);

export const achievements = pgTable(
  "achievements",
  {
    id: id(),
    userId: ownedBy(),
    /** Unique per user. */
    code: text("code").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    xp: integer("xp").notNull().default(0),
    exerciseId: uuid("exercise_id").references(() => exercises.id, { onDelete: "set null" }),
    /** Workout that unlocked it; undoing that workout revokes the achievement. */
    workoutId: uuid("workout_id").references(() => workouts.id, { onDelete: "cascade" }),
    unlockedAt: timestamp("unlocked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("achievements_user_code_idx").on(t.userId, t.code),
    // FK lookups: undoing a workout cascades, deleting an exercise sets null.
    index("achievements_workout_idx").on(t.workoutId),
    index("achievements_exercise_idx").on(t.exerciseId),
  ],
);

export interface RoutineExercise {
  exerciseId: string;
  sets: number;
  repMin: number;
  repMax: number;
}

export const ROUTINE_SOURCES = ["user", "trainer"] as const;
export type RoutineSource = (typeof ROUTINE_SOURCES)[number];
export const ROUTINE_STATUSES = ["proposed", "accepted", "rejected"] as const;
export type RoutineStatus = (typeof ROUTINE_STATUSES)[number];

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
    userId: ownedBy(),
    name: text("name").notNull(),
    active: boolean("active").notNull().default(false),
    days: jsonb("days")
      .$type<RoutineDay[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** Monday the current 4-week mesocycle started (set when the cycle is restarted). NULL = derive from created_at. */
    cycleStartDate: date("cycle_start_date", { mode: "string" }),
    /** Set when the routine was copied from a friend's routine (provenance only). */
    copiedFromUserId: uuid("copied_from_user_id").references(() => users.id, { onDelete: "set null" }),
    /** "user" (the person, the coach, onboarding or a copy) or "trainer" (prepared by a TNT trainer). */
    source: text("source").$type<RoutineSource>().notNull().default("user"),
    /**
     * "accepted" for every routine the person owns; a trainer's routine starts "proposed"
     * and becomes "accepted" (and active) or "rejected" when the person answers.
     */
    status: text("status").$type<RoutineStatus>().notNull().default("accepted"),
    /** Trainer who prepared it (source "trainer"). */
    assignedByUserId: uuid("assigned_by_user_id").references(() => users.id, { onDelete: "set null" }),
    /** Template it came from (provenance only). */
    templateId: uuid("template_id"),
    /** For a trainer proposal that adjusts the member's routine: the active routine it was prepared from (provenance only). */
    adjustsRoutineId: uuid("adjusts_routine_id"),
    /** When the person accepted or rejected a proposed routine. */
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    /** Last time the routine became the active one (null = active since it was created). */
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    /** Last time another routine replaced it (null = never active, or replaced before this was recorded). */
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
    /**
     * When the person deleted it from "Rutinas guardadas" (soft delete): hidden from every list
     * and never active again, but its past active periods still count for the streak.
     */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  // At most one active routine per user.
  (t) => [
    uniqueIndex("routines_user_active_idx")
      .on(t.userId)
      .where(sql`${t.active}`),
  ],
);

/**
 * Earlier active periods of a routine that was made active again: `routines.activated_at` /
 * `deactivated_at` only hold its latest period, so each one is copied here before activating
 * it again (the streak keeps following it on those dates).
 */
export const routinePeriods = pgTable(
  "routine_periods",
  {
    id: id(),
    userId: ownedBy(),
    routineId: uuid("routine_id")
      .notNull()
      .references(() => routines.id, { onDelete: "cascade" }),
    /** The routine's weekdays and exercises during that period. */
    days: jsonb("days").$type<RoutineDay[]>().notNull(),
    activatedAt: timestamp("activated_at", { withTimezone: true }).notNull(),
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("routine_periods_user_idx").on(t.userId), index("routine_periods_routine_idx").on(t.routineId)],
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: id(),
    userId: ownedBy(),
    role: chatRoleEnum("role").notNull(),
    content: text("content").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("chat_messages_user_created_idx").on(t.userId, t.createdAt)],
);

/**
 * One row per Claude attempt of a coach turn (cost tracking): a turn that escalated from
 * the fast to the smart model has two rows, the retry with `escalated = true`. Turns =
 * rows with `escalated = false`. Tokens are summed over every API call of the attempt;
 * the cost is an estimate from src/domain/coachPricing.ts.
 */
export const coachUsageEvents = pgTable(
  "coach_usage_events",
  {
    id: id(),
    userId: ownedBy(),
    createdAt: createdAt(),
    model: text("model").notNull(),
    tier: text("tier").$type<CoachTier>().notNull(),
    routeReason: text("route_reason").notNull(),
    escalated: boolean("escalated").notNull().default(false),
    /** ok | empty | refusal | max_iterations | truncated (max_tokens / context window) | error | unavailable (rate limit / auth). */
    outcome: text("outcome").$type<CoachAttemptOutcome>().notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cacheReadInputTokens: integer("cache_read_input_tokens").notNull().default(0),
    cacheCreationInputTokens: integer("cache_creation_input_tokens").notNull().default(0),
    /** API calls made by the tool loop in this attempt. */
    iterations: integer("iterations").notNull().default(0),
    estimatedCostUsd: num("estimated_cost_usd", 12, 6).notNull().default(0),
  },
  (t) => [
    index("coach_usage_events_user_created_idx").on(t.userId, t.createdAt),
    index("coach_usage_events_created_idx").on(t.createdAt),
  ],
);

// ---------------------------------------------------------------------------
// Body and watch data (Google Health sync + manual weight)
// ---------------------------------------------------------------------------

export const bodyWeightLogs = pgTable(
  "body_weight_logs",
  {
    id: id(),
    userId: ownedBy(),
    measuredOn: date("measured_on", { mode: "string" }).notNull(),
    weightKg: num("weight_kg", 5, 2).notNull(),
    source: measurementSourceEnum("source").notNull().default("manual"),
    /** Google Health data point id (NULL for manual entries). */
    externalId: text("external_id"),
    createdAt: createdAt(),
  },
  (t) => [
    index("body_weight_logs_user_date_idx").on(t.userId, t.measuredOn),
    uniqueIndex("body_weight_logs_user_source_external_idx").on(t.userId, t.source, t.externalId),
  ],
);

/** One row per user and day: totals from the watch (NULL = no data that day). */
export const dailyMetrics = pgTable(
  "daily_metrics",
  {
    id: id(),
    userId: ownedBy(),
    date: date("date", { mode: "string" }).notNull(),
    steps: integer("steps"),
    restingHr: integer("resting_hr"),
    sleepMinutes: integer("sleep_minutes"),
    activeMinutes: integer("active_minutes"),
    source: measurementSourceEnum("source").notNull().default("google_health"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("daily_metrics_user_date_idx").on(t.userId, t.date)],
);

/**
 * Google Health connection state per user (the tokens live in oauth_tokens). `cursors`
 * holds, per data type, the date (YYYY-MM-DD) the next sync starts from: a failing type
 * keeps its cursor while the others advance.
 */
export const healthConnections = pgTable("health_connections", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  status: healthConnectionStatusEnum("status").notNull().default("connected"),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  /** Claimed atomically by each sync (throttle + no concurrent syncs). */
  lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
  cursors: jsonb("cursors").$type<Partial<Record<HealthDataType, string>>>().notNull().default(sql`'{}'::jsonb`),
  summary: jsonb("summary").$type<Partial<Record<HealthDataType, HealthTypeSummary>>>().notNull().default(sql`'{}'::jsonb`),
  lastError: text("last_error"),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Friends (mutual friendships, blocks, privacy settings, in-app notifications)
// ---------------------------------------------------------------------------

export const friendshipStatusEnum = pgEnum("friendship_status", ["pending", "accepted", "declined"]);

/**
 * One row per pair of people, whatever the direction (unique on least/greatest):
 * a pending request (requester → addressee), an accepted friendship, or a declined
 * request (kept so the requester cannot re-send it straight away).
 */
export const friendships = pgTable(
  "friendships",
  {
    id: id(),
    requesterId: uuid("requester_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    addresseeId: uuid("addressee_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: friendshipStatusEnum("status").notNull().default("pending"),
    createdAt: createdAt(),
    /** When the addressee accepted or declined. */
    respondedAt: timestamp("responded_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("friendships_pair_idx").on(sql`least(${t.requesterId}, ${t.addresseeId})`, sql`greatest(${t.requesterId}, ${t.addresseeId})`),
    index("friendships_addressee_idx").on(t.addresseeId, t.status),
    index("friendships_requester_idx").on(t.requesterId, t.status),
    check("friendships_not_self", sql`${t.requesterId} <> ${t.addresseeId}`),
  ],
);

/** `blocker` blocked `blocked`: neither can find, request or see the other. */
export const userBlocks = pgTable(
  "user_blocks",
  {
    blockerId: uuid("blocker_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    blockedId: uuid("blocked_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.blockerId, t.blockedId] }),
    index("user_blocks_blocked_idx").on(t.blockedId),
    check("user_blocks_not_self", sql`${t.blockerId} <> ${t.blockedId}`),
  ],
);

/** Per-user privacy for friends (no row = the defaults of domain/privacy.ts DEFAULT_PRIVACY). */
export const userPrivacy = pgTable("user_privacy", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** "friends" | "nobody" (domain/privacy.ts ACTIVITY_VISIBILITY). */
  activityVisibility: text("activity_visibility").$type<ActivityVisibility>().notNull().default("friends"),
  shareRoutine: boolean("share_routine").notNull().default(true),
  shareAchievements: boolean("share_achievements").notNull().default(true),
  shareWorkouts: boolean("share_workouts").notNull().default(true),
  /** Weight trend only; requires an explicit opt-in (body_share_confirmed_at records it). */
  shareBodyWeight: boolean("share_body_weight").notNull().default(false),
  bodyShareConfirmedAt: timestamp("body_share_confirmed_at", { withTimezone: true }),
  /** Appears in username search. Off → only reachable through the personal invite link. */
  discoverable: boolean("discoverable").notNull().default(true),
  /** Appears in the branch ("Tu sede") and global gym rankings of Juntos. Off → only friends see their visits. */
  showInGymRankings: boolean("show_in_gym_rankings").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A person's custom app avatar (the picture friends see instead of the Google photo). The
 * bytes are re-encoded server-side (square WebP, no metadata). `public_id` names it in URLs
 * (/api/avatars/<public_id>?v=<version>) so client payloads never carry internal user ids;
 * `version` grows on every replacement and busts browser caches. Never the TNT photo.
 */
export const userAvatars = pgTable(
  "user_avatars",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    publicId: uuid("public_id").notNull().unique().defaultRandom(),
    bytes: bytea("bytes").notNull(),
    contentType: text("content_type").notNull().default("image/webp"),
    byteSize: integer("byte_size").notNull(),
    /** Side of the square image, in pixels. */
    size: smallint("size").notNull(),
    version: integer("version").notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("user_avatars_content_type", sql`${t.contentType} = 'image/webp'`),
    check("user_avatars_byte_size", sql`${t.byteSize} between 1 and 1048576 and ${t.byteSize} = octet_length(${t.bytes})`),
    check("user_avatars_size", sql`${t.size} between 1 and 512`),
    check("user_avatars_version", sql`${t.version} >= 1`),
  ],
);

export const NOTIFICATION_TYPES = [
  "friend_request",
  "friend_accepted",
  "routine_copied",
  "trainer_routine",
  "session_invite",
  "session_accepted",
  "session_cancelled",
  "session_declined",
  "duo_completed",
  "challenge_invite",
  "challenge_accepted",
  "announcement",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/**
 * In-app notifications. `entity_id` is the related row (e.g. the friendship of a request; for an
 * `announcement`, the push_campaigns row, whose title and body are the text; no actor).
 */
export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: ownedBy(),
    type: text("type").$type<NotificationType>().notNull(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "cascade" }),
    entityId: uuid("entity_id"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("notifications_user_created_idx").on(t.userId, t.createdAt),
    index("notifications_user_unread_idx")
      .on(t.userId)
      .where(sql`${t.readAt} is null`),
    // One announcement per person and campaign: a resumed campaign delivery never repeats it.
    uniqueIndex("notifications_announcement_idx")
      .on(t.userId, t.entityId)
      .where(sql`${t.type} = 'announcement'`),
  ],
);

// ---------------------------------------------------------------------------
// Web Push (phone reminders). See src/server/push/ and domain/push.ts.
// ---------------------------------------------------------------------------

/**
 * One browser/phone that accepted pushes (PushSubscription). `endpoint` is the push service URL
 * (unique per device); `p256dh` / `auth` are its encryption keys. Removed when the person turns
 * pushes off on that device or the push service answers 404/410.
 */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: id(),
    userId: ownedBy(),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    /** Short browser description (first 120 chars of the user agent), only to tell devices apart. */
    userAgent: text("user_agent"),
    createdAt: createdAt(),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    /** Failed deliveries in a row (other than 404/410); reset by a success. */
    failureCount: integer("failure_count").notNull().default(0),
  },
  (t) => [index("push_subscriptions_user_idx").on(t.userId)],
);

/** Which pushes a person wants (domain/push.ts PushPreferences). No row = every default. */
export const notificationPreferences = pgTable("notification_preferences", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  trainingReminder: boolean("training_reminder").notNull().default(true),
  streakRisk: boolean("streak_risk").notNull().default(true),
  weeklyGoal: boolean("weekly_goal").notNull().default(true),
  social: boolean("social").notNull().default(true),
  /** Unused: the monthly ranking push was removed (owner decision 2026-12). Kept, never dropped. */
  monthlyResults: boolean("monthly_results").notNull().default(true),
  motivation: boolean("motivation").notNull().default(true),
  /**
   * Unused: "Promociones y eventos" is always on for whoever has notifications on, there is no
   * switch anymore (owner decision 2026-12). Old rows may still hold false; nothing reads it.
   * Kept, never dropped.
   */
  promotions: boolean("promotions").notNull().default(true),
  /** `HH:MM` (app time zone) of the morning training reminder. */
  morningTime: text("morning_time").notNull().default("07:00"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Pushes already sent: one row per person, kind and dedupe key (a day, an ISO week, a
 * notification or campaign id), so nothing is pushed twice and the daily cap can be counted.
 * Holds no text. Rows older than PUSH_LOG_RETENTION_DAYS are pruned by the scheduler.
 */
export const pushLog = pgTable(
  "push_log",
  {
    userId: ownedBy(),
    kind: text("kind").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.kind, t.dedupeKey] }),
    index("push_log_user_sent_idx").on(t.userId, t.sentAt),
    index("push_log_sent_idx").on(t.sentAt),
  ],
);

export const PUSH_CAMPAIGN_STATUSES = ["scheduled", "sending", "sent", "canceled", "expired"] as const;
export type PushCampaignStatus = (typeof PUSH_CAMPAIGN_STATUSES)[number];

/** Who an admin campaign goes to (domain/campaigns.ts CampaignAudience). */
export interface PushCampaignAudienceJson {
  scope: "all" | "district";
  /** scope "district": the district as TNT gives it ("San Miguel"). */
  district?: string;
  excludeTrainers: boolean;
}

/**
 * Custom notifications sent by admins (promotions, events, notices): Perfil → Administración →
 * Notificaciones (src/server/push/adminCampaigns.ts). `scheduled_for` is when it goes out (now
 * for "Enviar ahora"); the scheduler tick sends due ones. `recipient_count` = people who got the
 * in-app notification, `sent_count` / `failed_count` = phone pushes. `expired`: a scheduled one the
 * scheduler could not send in time (server down), never sent late. Holds no personal data.
 */
export const pushCampaigns = pgTable(
  "push_campaigns",
  {
    id: id(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    url: text("url").notNull().default("/"),
    audience: jsonb("audience").$type<PushCampaignAudienceJson>().notNull(),
    status: text("status").$type<PushCampaignStatus>().notNull().default("scheduled"),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    recipientCount: integer("recipient_count").notNull().default(0),
    sentCount: integer("sent_count").notNull().default(0),
    failedCount: integer("failed_count").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    check("push_campaigns_status", sql`${t.status} in ('scheduled', 'sending', 'sent', 'canceled', 'expired')`),
    index("push_campaigns_status_idx").on(t.status, t.scheduledFor),
    index("push_campaigns_scheduled_idx").on(t.scheduledFor),
  ],
);

// ---------------------------------------------------------------------------
// Train together (session invites and consistency challenges). See src/server/together/.
// ---------------------------------------------------------------------------

/** SQL `'a', 'b'` list for check constraints built from the status constants. */
const sqlList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(", "));

export const INVITE_STATUSES = ["pending", "accepted", "declined", "cancelled"] as const;
export type InviteStatus = (typeof INVITE_STATUSES)[number];

/**
 * Invitation to train together on a local date and time (wall clock of APP_TIMEZONE,
 * never a timestamptz). At most one live (pending/accepted) invite per pair and date.
 * "Expired" and "past" are derived from `session_date`, never stored.
 */
export const trainingInvites = pgTable(
  "training_invites",
  {
    id: id(),
    inviterId: uuid("inviter_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    inviteeId: uuid("invitee_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sessionDate: date("session_date", { mode: "string" }).notNull(),
    /** Local `HH:MM` (seconds always 00); Postgres returns `HH:MM:SS`, so readers slice to 5. */
    sessionTime: time("session_time").notNull(),
    note: text("note").notNull().default(""),
    status: text("status").$type<InviteStatus>().notNull().default("pending"),
    cancelledById: uuid("cancelled_by_id").references(() => users.id, { onDelete: "set null" }),
    /** Set once, when both people qualified for the duo bonus (even if the weekly cap gave no XP). */
    duoAwardedAt: timestamp("duo_awarded_at", { withTimezone: true }),
    createdAt: createdAt(),
    /** Accept/decline/cancel time; for accepted rows, the acceptance time used by the duo rule. */
    respondedAt: timestamp("responded_at", { withTimezone: true }),
  },
  (t) => [
    index("training_invites_invitee_idx").on(t.inviteeId, t.status, t.sessionDate),
    index("training_invites_inviter_idx").on(t.inviterId, t.status, t.sessionDate),
    index("training_invites_inviter_created_idx").on(t.inviterId, t.createdAt),
    uniqueIndex("training_invites_pair_date_idx")
      .on(sql`least(${t.inviterId}, ${t.inviteeId})`, sql`greatest(${t.inviterId}, ${t.inviteeId})`, t.sessionDate)
      .where(sql`${t.status} in ('pending', 'accepted')`),
    check("training_invites_not_self", sql`${t.inviterId} <> ${t.inviteeId}`),
    check("training_invites_note_len", sql`char_length(${t.note}) <= 140`),
    check("training_invites_status", sql`${t.status} in (${sqlList(INVITE_STATUSES)})`),
  ],
);

export const CHALLENGE_STATUSES = ["pending", "active", "finished", "declined", "cancelled", "expired"] as const;
export type ChallengeStatus = (typeof CHALLENGE_STATUSES)[number];

/**
 * Two friends each commit to hit their own routine plan for 2 or 4 ISO weeks. Targets
 * are snapshots (routine days at creation / acceptance). At most one live
 * (pending/active) challenge per pair.
 */
export const consistencyChallenges = pgTable(
  "consistency_challenges",
  {
    id: id(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    opponentId: uuid("opponent_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    weeks: smallint("weeks").notNull(),
    /** Monday after acceptance; null while pending. */
    startWeek: date("start_week", { mode: "string" }),
    /** Monday of the last week (`start_week + 7 * (weeks - 1)`); set on accept. */
    endWeek: date("end_week", { mode: "string" }),
    creatorTarget: smallint("creator_target").notNull(),
    opponentTarget: smallint("opponent_target"),
    status: text("status").$type<ChallengeStatus>().notNull().default("pending"),
    cancelledById: uuid("cancelled_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    /** Set on cancel, finish or expiry. */
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => [
    index("consistency_challenges_creator_idx").on(t.creatorId, t.status),
    index("consistency_challenges_opponent_idx").on(t.opponentId, t.status),
    index("consistency_challenges_creator_created_idx").on(t.creatorId, t.createdAt),
    uniqueIndex("consistency_challenges_pair_live_idx")
      .on(sql`least(${t.creatorId}, ${t.opponentId})`, sql`greatest(${t.creatorId}, ${t.opponentId})`)
      .where(sql`${t.status} in ('pending', 'active')`),
    check("consistency_challenges_not_self", sql`${t.creatorId} <> ${t.opponentId}`),
    check("consistency_challenges_weeks", sql`${t.weeks} in (2, 4)`),
    check("consistency_challenges_creator_target", sql`${t.creatorTarget} between 1 and 7`),
    check(
      "consistency_challenges_opponent_target",
      sql`${t.opponentTarget} is null or ${t.opponentTarget} between 1 and 7`,
    ),
    check("consistency_challenges_status", sql`${t.status} in (${sqlList(CHALLENGE_STATUSES)})`),
    check(
      "consistency_challenges_start_monday",
      sql`${t.startWeek} is null or extract(isodow from ${t.startWeek}) = 1`,
    ),
  ],
);

// ---------------------------------------------------------------------------
// TNT integration (members, membership, access QR, trainers). See src/server/tnt/.
// ---------------------------------------------------------------------------

export const TNT_LINK_METHODS = ["email", "otp", "staff"] as const;
export type TntLinkMethod = (typeof TNT_LINK_METHODS)[number];

/**
 * A person's link to their TNT member record. At most one ACTIVE link per user and
 * per TNT member (partial unique indexes on revoked_at IS NULL); unlinking sets
 * `revoked_at`, so the history stays and the person can link again later.
 */
export const tntMemberLinks = pgTable(
  "tnt_member_links",
  {
    id: id(),
    userId: ownedBy(),
    tntMemberId: text("tnt_member_id").notNull(),
    memberCode: text("member_code").notNull(),
    method: text("method").$type<TntLinkMethod>().notNull(),
    linkedAt: timestamp("linked_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("tnt_member_links_user_active_idx")
      .on(t.userId)
      .where(sql`${t.revokedAt} is null`),
    uniqueIndex("tnt_member_links_member_active_idx")
      .on(t.tntMemberId)
      .where(sql`${t.revokedAt} is null`),
  ],
);

/**
 * The open OTP challenge of the fallback linking form (one per user). Holds TNT's
 * challenge id so the code can only be verified by the person who asked for it.
 * Never holds the document number.
 */
export const tntLinkChallenges = pgTable("tnt_link_challenges", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  challengeId: text("challenge_id").notNull(),
  memberCode: text("member_code").notNull(),
  maskedDestination: text("masked_destination").notNull(),
  attempts: integer("attempts").notNull().default(0),
  createdAt: createdAt(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

/**
 * Short-lived cache of what TNT says about a signed-in email (member / staff), used by
 * the invite gate, the "¿Eres tú?" link suggestion and the trainer role. Keyed by the
 * lowercased email. Holds ids and flags only.
 */
export const tntIdentityChecks = pgTable("tnt_identity_checks", {
  email: text("email").primaryKey(),
  memberId: text("member_id"),
  memberActive: boolean("member_active").notNull().default(false),
  staffId: text("staff_id"),
  staffActive: boolean("staff_active").notNull().default(false),
  staffRole: text("staff_role"),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Pre-login "sign in with my email" challenges (src/server/auth/emailLogin.ts). The id is
 * random and is the only thing the browser holds (an httpOnly cookie). `email` is the
 * normalised address, kept only until the sign-in completes or the row expires (rows are
 * deleted on success, after too many wrong codes, and when expired). After TNT verified
 * the code the row holds the member and the SHA-256 of a one-time server-side proof that
 * the Credentials provider consumes exactly once.
 */
export const loginChallenges = pgTable(
  "login_challenges",
  {
    id: uuid("id").primaryKey(),
    /** HMAC of the normalised email (rate limits, replacing an earlier pending row). */
    emailHash: text("email_hash").notNull(),
    email: text("email").notNull(),
    tntChallengeId: text("tnt_challenge_id").notNull(),
    maskedDestination: text("masked_destination").notNull(),
    attempts: integer("attempts").notNull().default(0),
    /** Set once TNT verified the code. */
    tntMemberId: text("tnt_member_id"),
    memberCode: text("member_code"),
    memberName: text("member_name"),
    proofHash: text("proof_hash"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    createdAt: createdAt(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("login_challenges_email_hash_idx").on(t.emailHash), index("login_challenges_expires_idx").on(t.expiresAt)],
);

/**
 * Database-backed rate limit hits (shared by every server process, unlike the in-memory
 * limiter). `bucket` is a hashed key such as `login-email:<hmac>` or `login-ip:<hmac>`:
 * never a plain email or IP. Rows older than a day are deleted when new ones are added.
 */
export const rateLimitEvents = pgTable(
  "rate_limit_events",
  {
    id: id(),
    bucket: text("bucket").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("rate_limit_events_bucket_idx").on(t.bucket, t.createdAt), index("rate_limit_events_created_idx").on(t.createdAt)],
);

/**
 * Last membership summary TNT returned for a linked person (stale-while-revalidate).
 * The access QR payload is NOT stored here: /acceso asks TNT on every online open
 * and the device keeps its own offline copy.
 */
export const tntMembershipCache = pgTable(
  "tnt_membership_cache",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    tntMemberId: text("tnt_member_id").notNull(),
    summary: jsonb("summary").$type<TntMembershipSnapshot>().notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
    /** Last failed refresh (TNT down); newer than fetched_at → the page says the data may be old. */
    lastErrorAt: timestamp("last_error_at", { withTimezone: true }),
    /**
     * The member's home branch ("sede principal": summary.homeGym), copied out of the snapshot
     * on every save so the branch ranking groups members in SQL. NULL when TNT gives none.
     */
    homeGymId: text("home_gym_id"),
    homeGymName: text("home_gym_name"),
    homeGymDistrict: text("home_gym_district"),
    /**
     * The district normalized for grouping ("san miguel" for "SAN MIGUEL "): the sede ranking
     * filters on it (indexed, with real planner statistics). Generated by Postgres, so no app
     * code writes it.
     */
    homeGymDistrictKey: text("home_gym_district_key").generatedAlwaysAs(sql`lower(btrim("home_gym_district"))`),
  },
  (t) => [
    index("tnt_membership_cache_home_gym_idx").on(t.homeGymId),
    index("tnt_membership_cache_district_key_idx").on(t.homeGymDistrictKey),
  ],
);

export const TRAINER_SOURCES = ["tnt", "admin"] as const;
export type TrainerSource = (typeof TRAINER_SOURCES)[number];

/**
 * Trainer role. Granted automatically when the signed-in email resolves to an active
 * TNT staff user with role "trainer" (source "tnt", re-verified at sign-in and every
 * 24 h, revoked when TNT says inactive), or manually by an admin (source "admin").
 */
export const trainerProfiles = pgTable("trainer_profiles", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  tntStaffId: text("tnt_staff_id"),
  gymIds: text("gym_ids").array().notNull().default(sql`'{}'::text[]`),
  external: boolean("external").notNull().default(false),
  displayName: text("display_name"),
  source: text("source").$type<TrainerSource>().notNull(),
  grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
  verifiedAt: timestamp("verified_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

/**
 * Members a trainer may work with: written only after TNT's trainer/member-lookup
 * allowed it (TNT decides the scope from the member's plan access), and re-asked to
 * TNT on every view or change.
 */
export const trainerMembers = pgTable(
  "trainer_members",
  {
    id: id(),
    trainerUserId: uuid("trainer_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tntMemberId: text("tnt_member_id").notNull(),
    memberCode: text("member_code").notNull(),
    displayName: text("display_name").notNull(),
    homeGymName: text("home_gym_name"),
    membershipActive: boolean("membership_active").notNull().default(false),
    /** Sedes the member's current membership may enter, as TNT's lookup reported them. */
    accessGymNames: text("access_gym_names").array().notNull().default(sql`'{}'::text[]`),
    verifiedAt: timestamp("verified_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("trainer_members_pair_idx").on(t.trainerUserId, t.tntMemberId)],
);

/**
 * `adjust_routine`: the trainer sent a proposal that adjusts the member's current routine.
 * `scope_denied`: TNT said the member is no longer in the trainer's scope when they tried to open it.
 */
export const TRAINER_AUDIT_ACTIONS = ["lookup", "view", "create_routine", "update_routine", "assign_template", "adjust_routine", "scope_denied"] as const;
export type TrainerAuditAction = (typeof TRAINER_AUDIT_ACTIONS)[number];

/**
 * Append-only log of every trainer view of, or change to, a member's data. No foreign
 * keys (rows outlive accounts) and a trigger rejects UPDATE and DELETE.
 */
export const trainerAuditLog = pgTable(
  "trainer_audit_log",
  {
    id: id(),
    trainerUserId: uuid("trainer_user_id").notNull(),
    tntStaffId: text("tnt_staff_id"),
    memberUserId: uuid("member_user_id"),
    tntMemberId: text("tnt_member_id").notNull(),
    action: text("action").$type<TrainerAuditAction>().notNull(),
    routineId: uuid("routine_id"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    ip: text("ip"),
    userAgent: text("user_agent"),
  },
  (t) => [index("trainer_audit_log_member_idx").on(t.tntMemberId, t.at), index("trainer_audit_log_trainer_idx").on(t.trainerUserId, t.at)],
);

/**
 * Reusable routine templates of trainers: sets and rep ranges only (never weights:
 * the progression engine uses each member's own history). Personal, or shared with
 * the trainer's sedes (`shared_gym_ids`, copied from the trainer when saved).
 */
export const trainerTemplates = pgTable(
  "trainer_templates",
  {
    id: id(),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    level: experienceEnum("level").notNull().default("beginner"),
    goal: goalEnum("goal").notNull().default("general"),
    days: jsonb("days")
      .$type<RoutineDay[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    shared: boolean("shared").notNull().default(false),
    sharedGymIds: text("shared_gym_ids").array().notNull().default(sql`'{}'::text[]`),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("trainer_templates_owner_idx").on(t.ownerUserId)],
);

/**
 * A routine a trainer prepared for a TNT member who has not linked the app yet. When
 * that member links, it becomes a proposed routine (and a notification). A routine still
 * waiting after PENDING_ROUTINE_TTL_DAYS (server/trainer/assignments.ts), or whose trainer
 * lost the role, is marked `expired_at` and never delivered; the row is kept.
 */
export const pendingTrainerRoutines = pgTable(
  "pending_trainer_routines",
  {
    id: id(),
    tntMemberId: text("tnt_member_id").notNull(),
    trainerUserId: uuid("trainer_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    days: jsonb("days").$type<RoutineDay[]>().notNull(),
    templateId: uuid("template_id"),
    createdAt: createdAt(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    deliveredRoutineId: uuid("delivered_routine_id").references(() => routines.id, { onDelete: "set null" }),
    expiredAt: timestamp("expired_at", { withTimezone: true }),
  },
  (t) => [index("pending_trainer_routines_member_idx").on(t.tntMemberId)],
);

/**
 * Days the linked TNT member entered the gym (a GRANTED door / QR entry, in the app time
 * zone). Only the date is kept: never the time, the door, the QR payload or the member code.
 * Synced from TNT (src/server/attendance) and recorded by the /acceso welcome.
 */
export const gymVisits = pgTable(
  "gym_visits",
  {
    userId: ownedBy(),
    visitDate: date("visit_date", { mode: "string" }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.visitDate] })],
);

/**
 * Weekly visit goal history ("Mi meta: 3 días por semana"). A week's goal is the row with the
 * latest `effective_week` (an ISO week's Monday) on or before it, so changing the goal never
 * rewrites past weeks. One row per user and week (a second change that week updates it).
 */
export const attendanceGoals = pgTable(
  "attendance_goals",
  {
    userId: ownedBy(),
    weeklyGoal: smallint("weekly_goal").notNull(),
    effectiveWeek: date("effective_week", { mode: "string" }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.effectiveWeek] }),
    check("attendance_goals_weekly_goal", sql`${t.weeklyGoal} between 1 and 7`),
    check("attendance_goals_monday", sql`extract(isodow from ${t.effectiveWeek}) = 1`),
  ],
);

/**
 * `tnt_unlink`: an admin ended a member's TNT link (support case, e.g. a wrong link).
 * `exercise_*` / `category_*`: changes to the shared exercise library (admin panel); their
 * `details` carry the exercise or category id only.
 */
export const ADMIN_AUDIT_ACTIONS = [
  "tnt_unlink",
  "exercise_create",
  "exercise_update",
  "exercise_archive",
  "exercise_restore",
  "category_create",
  "category_update",
  "category_archive",
] as const;
export type AdminAuditAction = (typeof ADMIN_AUDIT_ACTIONS)[number];

/**
 * Append-only log of admin support actions on someone else's account. No foreign keys
 * (rows outlive accounts) and a trigger rejects UPDATE, DELETE and TRUNCATE.
 * `details` holds ids and codes only (e.g. the TNT member code), never personal data.
 */
export const adminAuditLog = pgTable(
  "admin_audit_log",
  {
    id: id(),
    actorUserId: uuid("actor_user_id").notNull(),
    targetUserId: uuid("target_user_id"),
    action: text("action").$type<AdminAuditAction>().notNull(),
    details: jsonb("details").$type<Record<string, string | null>>().notNull().default({}),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("admin_audit_log_target_idx").on(t.targetUserId, t.at)],
);

export type UserRow = typeof users.$inferSelect;
export type InviteRow = typeof invites.$inferSelect;
export type AthleteProfileRow = typeof athleteProfile.$inferSelect;
export type ExerciseRow = typeof exercises.$inferSelect;
export type ExerciseMediaRow = typeof exerciseMedia.$inferSelect;
export type ExerciseCategoryRow = typeof exerciseCategories.$inferSelect;
export type WorkoutRow = typeof workouts.$inferSelect;
export type AchievementRow = typeof achievements.$inferSelect;
export type RoutineRow = typeof routines.$inferSelect;
export type ChatMessageRow = typeof chatMessages.$inferSelect;
export type CoachUsageEventRow = typeof coachUsageEvents.$inferSelect;
export type BodyWeightLogRow = typeof bodyWeightLogs.$inferSelect;
export type DailyMetricsRow = typeof dailyMetrics.$inferSelect;
export type HealthConnectionRow = typeof healthConnections.$inferSelect;
export type FriendshipRow = typeof friendships.$inferSelect;
export type UserPrivacyRow = typeof userPrivacy.$inferSelect;
export type UserAvatarRow = typeof userAvatars.$inferSelect;
export type NotificationRow = typeof notifications.$inferSelect;
export type PushCampaignRow = typeof pushCampaigns.$inferSelect;
export type TntMemberLinkRow = typeof tntMemberLinks.$inferSelect;
export type TrainerProfileRow = typeof trainerProfiles.$inferSelect;
export type TrainerTemplateRow = typeof trainerTemplates.$inferSelect;
export type TrainingInviteRow = typeof trainingInvites.$inferSelect;
export type ConsistencyChallengeRow = typeof consistencyChallenges.$inferSelect;
export type AttendanceGoalRow = typeof attendanceGoals.$inferSelect;
