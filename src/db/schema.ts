import { sql } from "drizzle-orm";
import type { AdapterAccountType } from "next-auth/adapters";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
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
import type { CoachTier } from "../domain/coachRouting";
import type { HealthDataType, HealthTypeSummary } from "../domain/health";
import type { ActivityVisibility } from "../domain/privacy";

/** How one Claude attempt of a coach turn ended (coach_usage_events.outcome). */
export type CoachAttemptOutcome = "ok" | "empty" | "refusal" | "max_iterations" | "truncated" | "error" | "unavailable";

export const goalEnum = pgEnum("goal", GOALS);
export const experienceEnum = pgEnum("experience", EXPERIENCE_LEVELS);
export const exerciseTypeEnum = pgEnum("exercise_type", EXERCISE_TYPES);
export const muscleGroupEnum = pgEnum("muscle_group", MUSCLE_GROUPS);
export const createdByEnum = pgEnum("created_by", ["seed", "manual", "ai"]);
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
    /** Set by an admin from the invitations list: the coach answers with a friendly notice. */
    coachDisabled: boolean("coach_disabled").notNull().default(false),
    /**
     * Public handle for friends (lowercase, 3–20 of [a-z0-9_.], see domain/username.ts).
     * NULL only until the person's next request (assigned by server/social/usernames.ts).
     */
    username: text("username"),
    /** Last time the person chose their username (NULL = never: the first change is free). */
    usernameChangedAt: timestamp("username_changed_at", { withTimezone: true }),
    /** Secret of the personal "add me as a friend" link (/amigos/agregar/<token>); rotatable. */
    friendInviteToken: text("friend_invite_token").unique(),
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
    createdAt: createdAt(),
  },
  (t) => [
    index("workouts_performed_on_idx").on(t.performedOn),
    index("workouts_user_date_idx").on(t.userId, t.performedOn),
    // Re-syncing never duplicates a session (NULLs are distinct: app workouts are unaffected).
    uniqueIndex("workouts_user_source_external_idx").on(t.userId, t.source, t.externalId),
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
    /** Average heart rate (bpm) when the watch recorded it. */
    avgHeartRate: integer("avg_heart_rate"),
    source: activitySourceEnum("source").notNull().default("app"),
    /** Google Health data point id: imported (source google_health) or linked to this app log (source app). */
    externalId: text("external_id"),
    /** See strength_sets.logged_at. Imported logs use the session's end time. */
    loggedAt: timestamp("logged_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("cardio_logs_exercise_idx").on(t.exerciseId),
    index("cardio_logs_workout_idx").on(t.workoutId),
    // Per user through the workout (cardio_logs has no user_id); the service also checks per user.
    uniqueIndex("cardio_logs_workout_external_idx").on(t.workoutId, t.externalId),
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
  (t) => [uniqueIndex("achievements_user_code_idx").on(t.userId, t.code)],
);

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
    createdAt: createdAt(),
  },
  // At most one active routine per user.
  (t) => [
    uniqueIndex("routines_user_active_idx")
      .on(t.userId)
      .where(sql`${t.active}`),
  ],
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
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const NOTIFICATION_TYPES = ["friend_request", "friend_accepted", "routine_copied"] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** In-app notifications. `entity_id` is the related row (e.g. the friendship of a request). */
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
  ],
);

export type UserRow = typeof users.$inferSelect;
export type InviteRow = typeof invites.$inferSelect;
export type AthleteProfileRow = typeof athleteProfile.$inferSelect;
export type ExerciseRow = typeof exercises.$inferSelect;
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
export type NotificationRow = typeof notifications.$inferSelect;
