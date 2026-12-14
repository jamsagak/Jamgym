import { and, desc, eq, inArray, max, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, type DbExecutor } from "@/db/client";
import { achievements, cardioLogs, exercises, strengthSets, workouts, type ExerciseRow, type WorkoutRow } from "@/db/schema";
import { detectAchievements, isPersonalRecordCode } from "@/domain/achievements";
import { cardioTypeOf } from "@/domain/cardio";
import { isoWeekKey, isoWeekRange } from "@/domain/dates";
import { isTimedExercise } from "@/domain/exerciseMetrics";
import {
  dailyStrengthError,
  earliestLogDate,
  logDateError,
  MAX_BACKDATE_DAYS,
  strengthSetError,
  strengthSetsError,
  type DayStrengthLoad,
} from "@/domain/logRules";
import { missionAchievements, missionCode, type Mission } from "@/domain/missions";
import { isDeloadDate, mesocycleAnchor } from "@/domain/periodization";
import { epley1RM, round1 } from "@/domain/oneRepMax";
import { streakAchievements } from "@/domain/streak";
import { MUSCLE_GROUP_LABELS, type MuscleGroup } from "@/domain/types";
import { accumulateSkillXp, emptySkillXp, levelForXp, strengthSetXp, totalXp } from "@/domain/xp";
import { today } from "../clock";
import { UserFacingError } from "../errors";
import { requireExercise } from "../exercises/service";
import { exerciseVisibleTo } from "../exercises/visibility";
import {
  awardAchievements,
  getSkillXp,
  getTrainingStreak,
  getWeeklyMissions,
  type UnlockedAchievement,
} from "../gamification/service";
import {
  logWorkoutSchema,
  reviseSessionSetsSchema,
  sessionExerciseSchema,
  type LogWorkoutInput,
  type ReviseSessionSetsInput,
  type SessionExerciseInput,
} from "../schemas";
import { getActiveRoutineRow, routineStartedOn } from "../routines/repository";
import { evaluateChallenges } from "../together/challenges";
import { evaluateDuoSessions } from "../together/duo";
import {
  countTrainingDays,
  getCardioSessions,
  getPreviousBests,
  getSavedClientKeys,
  getStrengthSessions,
} from "./repository";

export interface LoggedStrengthSummary {
  exerciseId: string;
  exerciseName: string;
  sets: { weightKg: number; reps: number; rpe: number | null }[];
}

export interface LoggedCardioSummary {
  exerciseId: string;
  exerciseName: string;
  durationMin: number;
  speedKmh: number;
  inclinePct: number;
  distanceKm: number | null;
  rpe: number | null;
}

export interface LogWorkoutResult {
  workoutId: string;
  performedOn: string;
  title: string;
  strength: LoggedStrengthSummary[];
  cardio: LoggedCardioSummary[];
  xpGained: number;
  xpBySkill: Partial<Record<MuscleGroup, number>>;
  unlocked: UnlockedAchievement[];
  /** A retried request: everything was already saved, nothing was written or earned now. */
  alreadySaved: boolean;
}

function defaultTitle(groups: MuscleGroup[]): string {
  const unique = [...new Set(groups)];
  return unique.length ? unique.map((g) => MUSCLE_GROUP_LABELS[g]).join(" · ") : "Entrenamiento";
}

type StrengthEntry = {
  exerciseId: string;
  sets: { weightKg: number; reps: number; rpe?: number | null; clientKey?: string | null }[];
};
type CardioEntry = {
  exerciseId: string;
  durationMin: number;
  speedKmh: number;
  inclinePct: number;
  distanceKm?: number | null;
  rpe?: number | null;
  /** Watch imports only. */
  avgHeartRate?: number | null;
  source?: "app" | "google_health";
  externalId?: string | null;
  loggedAt?: Date;
  /** Key of the entry in its guided session (retries skip it). */
  clientKey?: string | null;
};

interface ResolvedEntries {
  ids: string[];
  strength: { exercise: ExerciseRow; sets: StrengthEntry["sets"] }[];
  cardio: (CardioEntry & { exercise: ExerciseRow })[];
}

/**
 * Loads the exercises of the entries (only ones the user can see) and checks each one
 * is logged with the right type.
 */
async function resolveEntries(
  tx: DbExecutor,
  userId: string,
  input: { strength: StrengthEntry[]; cardio: CardioEntry[] },
): Promise<ResolvedEntries> {
  const ids = [...new Set([...input.strength.map((s) => s.exerciseId), ...input.cardio.map((c) => c.exerciseId)])];
  const rows = ids.length
    ? await tx
        .select()
        .from(exercises)
        .where(and(inArray(exercises.id, ids), exerciseVisibleTo(userId)))
    : [];
  const byId = new Map<string, ExerciseRow>(rows.map((r) => [r.id, r]));
  const get = (id: string, type: "strength" | "cardio") => {
    const exercise = byId.get(id);
    if (!exercise) throw new UserFacingError(`No existe el ejercicio ${id}.`);
    if (exercise.type !== type) {
      throw new UserFacingError(
        type === "strength"
          ? `"${exercise.name}" es un ejercicio de cardio: regístralo con duración y velocidad.`
          : `"${exercise.name}" es un ejercicio de fuerza: regístralo con series y repeticiones.`,
      );
    }
    return exercise;
  };
  return {
    ids,
    strength: input.strength.map((entry) => ({ exercise: get(entry.exerciseId, "strength"), sets: entry.sets })),
    cardio: input.cardio.map((entry) => ({ ...entry, exercise: get(entry.exerciseId, "cardio") })),
  };
}

/**
 * Refuses a log that would pass the per-day limits (sets per exercise, strength XP), counting
 * every workout of that date. A per-user/day lock keeps parallel logs from both passing.
 */
async function requireRoomInDay(
  tx: DbExecutor,
  userId: string,
  performedOn: string,
  strength: ResolvedEntries["strength"],
): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`log-day:${userId}:${performedOn}`}))`);
  const saved = await tx
    .select({ exerciseId: strengthSets.exerciseId, weightKg: strengthSets.weightKg, reps: strengthSets.reps })
    .from(strengthSets)
    .innerJoin(workouts, eq(workouts.id, strengthSets.workoutId))
    .where(and(eq(workouts.userId, userId), eq(workouts.performedOn, performedOn)));
  const day: DayStrengthLoad = { setsByExercise: {}, xp: 0 };
  for (const s of saved) {
    day.setsByExercise[s.exerciseId] = (day.setsByExercise[s.exerciseId] ?? 0) + 1;
    day.xp += strengthSetXp(s.weightKg, s.reps);
  }
  const logXp = strength.reduce((sum, e) => sum + e.sets.reduce((n, s) => n + strengthSetXp(s.weightKg, s.reps), 0), 0);
  const error = dailyStrengthError(
    day,
    strength.map(({ exercise, sets }) => ({ exerciseId: exercise.id, exerciseName: exercise.name, sets: sets.length })),
    logXp,
  );
  if (error) throw new UserFacingError(error);
}

/**
 * Writes resolved entries into an existing workout and runs the game layer on them:
 * XP, achievements (records, milestones, level-ups, weekly), weekly missions and the
 * training streak. Set numbers continue after the sets already in the workout.
 * Must run inside the caller's transaction.
 */
async function writeEntries(
  tx: DbExecutor,
  userId: string,
  workout: WorkoutRow,
  entries: ResolvedEntries,
  snapshot: { previousBests: Awaited<ReturnType<typeof getPreviousBests>>; skillXpBefore: Awaited<ReturnType<typeof getSkillXp>> },
): Promise<LogWorkoutResult> {
  const { strength, cardio, ids } = entries;
  const { previousBests, skillXpBefore } = snapshot;
  const todayStr = today();

  // Implausible sets (typos, or a fake 1000 kg × 300) never reach XP, records or progression.
  for (const { exercise, sets } of strength) {
    const bests = previousBests[exercise.id] ?? { maxWeightKg: null, maxE1rm: null };
    const error = strengthSetsError(sets, bests, { exerciseName: exercise.name, timed: isTimedExercise(exercise) });
    if (error) throw new UserFacingError(error);
  }
  if (strength.length) await requireRoomInDay(tx, userId, workout.performedOn, strength);

  const existing = strength.length
    ? await tx
        .select({ exerciseId: strengthSets.exerciseId, n: max(strengthSets.setNumber) })
        .from(strengthSets)
        .where(and(eq(strengthSets.workoutId, workout.id), inArray(strengthSets.exerciseId, ids)))
        .groupBy(strengthSets.exerciseId)
    : [];
  const setNumbers = new Map<string, number>(existing.map((r) => [r.exerciseId, r.n ?? 0]));
  const setRows = strength.flatMap(({ exercise, sets }) =>
    sets.map((s) => {
      const n = (setNumbers.get(exercise.id) ?? 0) + 1;
      setNumbers.set(exercise.id, n);
      return {
        workoutId: workout.id,
        exerciseId: exercise.id,
        setNumber: n,
        weightKg: s.weightKg,
        reps: s.reps,
        rpe: s.rpe ?? null,
        clientKey: s.clientKey ?? null,
      };
    }),
  );
  if (setRows.length) await tx.insert(strengthSets).values(setRows);
  if (cardio.length) {
    await tx.insert(cardioLogs).values(
      cardio.map((c) => ({
        workoutId: workout.id,
        exerciseId: c.exercise.id,
        durationMin: c.durationMin,
        speedKmh: c.speedKmh,
        inclinePct: c.inclinePct,
        distanceKm: c.distanceKm ?? null,
        rpe: c.rpe ?? null,
        avgHeartRate: c.avgHeartRate ?? null,
        source: c.source ?? "app",
        externalId: c.externalId ?? null,
        clientKey: c.clientKey ?? null,
        ...(c.loggedAt ? { loggedAt: c.loggedAt } : {}),
      })),
    );
  }

  const gained = accumulateSkillXp(
    strength.flatMap(({ exercise, sets }) =>
      sets.map((s) => ({ muscleGroup: exercise.muscleGroup, weightKg: s.weightKg, reps: s.reps })),
    ),
    cardio.map((c) => ({ ...c, cardioType: cardioTypeOf(c.exercise) })),
    emptySkillXp(),
  );
  const skillXpAfter = { ...skillXpBefore };
  for (const [muscle, xp] of Object.entries(gained) as [MuscleGroup, number][]) skillXpAfter[muscle] += xp;

  const week = isoWeekRange(workout.performedOn);
  const candidates = detectAchievements({
    strength: strength.map(({ exercise, sets }) => ({ exercise, sets: sets.map((s) => ({ ...s })) })),
    cardio: cardio.map((c) => ({ exercise: c.exercise, durationMin: c.durationMin, speedKmh: c.speedKmh })),
    previousBests,
    trainingDays: await countTrainingDays(tx, userId),
    trainingDaysThisWeek: await countTrainingDays(tx, userId, week),
    weekKey: isoWeekKey(workout.performedOn),
    skillXpBefore,
    skillXpAfter,
  });
  const unlocked = await awardAchievements(tx, userId, candidates, workout.id);
  // Train together: duo bonus for an accepted session on this workout's date (both people).
  unlocked.push(...(await evaluateDuoSessions(tx, userId, workout, todayStr)));
  // Consistency challenges the user just completed (own plan, every week hit).
  unlocked.push(...(await evaluateChallenges(tx, userId, workout, todayStr)));

  // Weekly missions of the workout's week and of the current week (may now be complete).
  for (const { weekKey, missions } of await missionWeeksOf(tx, userId, workout.performedOn, todayStr)) {
    unlocked.push(...(await awardAchievements(tx, userId, missionAchievements(weekKey, missions, todayStr), workout.id)));
  }

  // Training streak milestones.
  const streak = await getTrainingStreak(userId, todayStr, tx);
  unlocked.push(...(await awardAchievements(tx, userId, streakAchievements(streak), workout.id)));

  const xpBySkill = Object.fromEntries(Object.entries(gained).filter(([, xp]) => xp > 0));
  return {
    workoutId: workout.id,
    performedOn: workout.performedOn,
    title: workout.title,
    strength: strength.map(({ exercise, sets }) => ({
      exerciseId: exercise.id,
      exerciseName: exercise.name,
      sets: sets.map((s) => ({ weightKg: s.weightKg, reps: s.reps, rpe: s.rpe ?? null })),
    })),
    cardio: cardio.map((c) => ({
      exerciseId: c.exercise.id,
      exerciseName: c.exercise.name,
      durationMin: c.durationMin,
      speedKmh: c.speedKmh,
      inclinePct: c.inclinePct,
      distanceKm: c.distanceKm ?? null,
      rpe: c.rpe ?? null,
    })),
    xpGained: totalXp(gained),
    xpBySkill,
    unlocked,
    alreadySaved: false,
  };
}

/**
 * The weekly missions a workout dated `performedOn` can change: those of its own ISO week and,
 * when that is an earlier week (a backdated log or a late correction), today's week too.
 * For an earlier week the daily mission is left out: it is only ever judged for today.
 */
async function missionWeeksOf(
  tx: DbExecutor,
  userId: string,
  performedOn: string,
  todayStr: string,
): Promise<{ weekKey: string; missions: Mission[] }[]> {
  const current = await getWeeklyMissions(userId, todayStr, tx);
  if (isoWeekKey(performedOn) === current.weekKey) return [current];
  const past = await getWeeklyMissions(userId, performedOn, tx);
  return [{ weekKey: past.weekKey, missions: past.missions.filter((m) => !m.daily) }, current];
}

/** Result of a retried request whose entries were all saved before: nothing new was earned. */
function alreadySavedResult(workout: WorkoutRow): LogWorkoutResult {
  return {
    workoutId: workout.id,
    performedOn: workout.performedOn,
    title: workout.title,
    strength: [],
    cardio: [],
    xpGained: 0,
    xpBySkill: {},
    unlocked: [],
    alreadySaved: true,
  };
}

/** Drops the sets and cardio entries whose client key is already saved in the workout. */
async function withoutSavedEntries(tx: DbExecutor, workoutId: string, entries: ResolvedEntries): Promise<ResolvedEntries> {
  const keys = [
    ...entries.strength.flatMap((e) => e.sets.map((s) => s.clientKey)),
    ...entries.cardio.map((c) => c.clientKey),
  ].filter((k): k is string => !!k);
  const saved = await getSavedClientKeys(tx, workoutId, keys);
  if (!saved.size) return entries;
  const fresh = (key: string | null | undefined) => !key || !saved.has(key);
  return {
    ids: entries.ids,
    strength: entries.strength
      .map((e) => ({ ...e, sets: e.sets.filter((s) => fresh(s.clientKey)) }))
      .filter((e) => e.sets.length > 0),
    cardio: entries.cardio.filter((c) => fresh(c.clientKey)),
  };
}

/** Locks the user's workout created by this client session, if any. */
async function lockClientWorkout(tx: DbExecutor, userId: string, clientSessionId: string): Promise<WorkoutRow | undefined> {
  const [workout] = await tx
    .select()
    .from(workouts)
    .where(and(eq(workouts.userId, userId), eq(workouts.clientSessionId, clientSessionId)))
    .for("no key update");
  return workout;
}

/**
 * Whether `performedOn` falls in a planned deload week of the athlete's active routine. Stored
 * on the workout, so progression still skips it after the athlete switches routines (TR-08).
 */
async function inDeloadWeek(tx: DbExecutor, userId: string, performedOn: string): Promise<boolean> {
  const routine = await getActiveRoutineRow(tx, userId);
  if (!routine) return false;
  const anchor = mesocycleAnchor({ cycleStartDate: routine.cycleStartDate, routineStartedOn: routineStartedOn(routine) });
  return isDeloadDate(anchor, performedOn);
}

function requireLogDate(date: string, todayStr: string): void {
  const error = logDateError(date, todayStr);
  if (error) throw new UserFacingError(error);
}

async function snapshotBefore(tx: DbExecutor, userId: string, ids: string[]) {
  // Snapshot BEFORE inserting, for records and level-ups.
  return { previousBests: await getPreviousBests(tx, userId, ids), skillXpBefore: await getSkillXp(userId, tx) };
}

function titleFor(entries: ResolvedEntries): string {
  return defaultTitle([...entries.strength.map((s) => s.exercise.muscleGroup), ...entries.cardio.map(() => "cardio" as const)]);
}

/**
 * Logs a workout (strength sets and/or cardio). The manual forms and the AI coach
 * both call it. Runs achievement detection, XP, weekly missions and the streak
 * inside the same transaction and returns the achievements unlocked by this workout.
 */
export async function logWorkout(
  userId: string,
  raw: LogWorkoutInput,
  options: {
    /** Id of this form submission: retrying it returns the saved workout instead of a second one. */
    clientId?: string;
  } = {},
): Promise<LogWorkoutResult> {
  const input = logWorkoutSchema.parse(raw);
  const clientId = options.clientId ? z.uuid().parse(options.clientId) : null;
  const db = getDb();
  const todayStr = today();
  const performedOn = input.performedOn ?? todayStr;
  requireLogDate(performedOn, todayStr);

  return db.transaction(async (tx) => {
    const entries = await resolveEntries(tx, userId, input);
    const snapshot = await snapshotBefore(tx, userId, entries.ids);
    const [workout] = await tx
      .insert(workouts)
      .values({
        userId,
        performedOn,
        title: input.title || titleFor(entries),
        notes: input.notes ?? "",
        clientSessionId: clientId,
        deload: await inDeloadWeek(tx, userId, performedOn),
      })
      .onConflictDoNothing({ target: [workouts.userId, workouts.clientSessionId] })
      .returning();
    if (!workout) {
      // The same submission was already saved (the first response got lost).
      const saved = clientId ? await lockClientWorkout(tx, userId, clientId) : undefined;
      if (!saved) throw new Error("Workout insert returned no row");
      return alreadySavedResult(saved);
    }
    return writeEntries(tx, userId, workout, entries, snapshot);
  });
}

/**
 * Guided training mode: persists ONE finished exercise. Without `workoutId` it
 * creates the session's workout (dated today); with it, it appends to that same
 * workout, so a whole session is a single workouts row (workout milestones are
 * not inflated). Returns the achievements unlocked by this exercise.
 */
export async function logSessionExercise(userId: string, raw: SessionExerciseInput): Promise<LogWorkoutResult> {
  const input = sessionExerciseSchema.parse(raw);
  const db = getDb();
  const todayStr = today();
  const performedOn = input.performedOn ?? todayStr;
  requireLogDate(performedOn, todayStr);
  const keys = input.entryKeys ?? null;

  return db.transaction(async (tx) => {
    const resolved = await resolveEntries(tx, userId, {
      strength: input.strength
        ? [{ ...input.strength, sets: input.strength.sets.map((s, i) => ({ ...s, clientKey: keys?.[i] ?? null })) }]
        : [],
      cardio: input.cardio ? [{ ...input.cardio, clientKey: keys?.[0] ?? null }] : [],
    });
    let workout: WorkoutRow | undefined;
    if (input.workoutId) {
      // Row lock: two appends to the same session never interleave their set numbers.
      // NO KEY UPDATE (not UPDATE) so a friend's duo evaluation can still insert
      // achievements referencing this workout (FK check = KEY SHARE) without deadlocking.
      [workout] = await tx
        .select()
        .from(workouts)
        .where(and(eq(workouts.id, input.workoutId), eq(workouts.userId, userId)))
        .for("no key update");
      if (!workout) throw new UserFacingError("Ese entrenamiento ya no existe (¿lo deshiciste?). Empieza uno nuevo.");
      // A session saved late (offline, or finished from the banner) may still complete its
      // workout, within the same window as any backdated log.
      if (workout.performedOn < earliestLogDate(todayStr)) {
        throw new UserFacingError(
          `Ese entrenamiento es de hace más de ${MAX_BACKDATE_DAYS} días: ya no se puede completar.`,
        );
      }
    } else if (input.clientSessionId) {
      // A retried first save: the workout may already exist.
      workout = await lockClientWorkout(tx, userId, input.clientSessionId);
    }
    if (!workout) {
      [workout] = await tx
        .insert(workouts)
        .values({
          userId,
          performedOn,
          title: input.title || titleFor(resolved),
          notes: "",
          clientSessionId: input.clientSessionId ?? null,
          deload: await inDeloadWeek(tx, userId, performedOn),
        })
        .onConflictDoNothing({ target: [workouts.userId, workouts.clientSessionId] })
        .returning();
      // A concurrent retry created it first: use (and wait for) that one.
      if (!workout && input.clientSessionId) workout = await lockClientWorkout(tx, userId, input.clientSessionId);
      if (!workout) throw new Error("Workout insert returned no row");
    }
    // Sets a retried request already saved are skipped: no duplicate sets, XP or records.
    const entries = keys ? await withoutSavedEntries(tx, workout.id, resolved) : resolved;
    if (entries.strength.length + entries.cardio.length === 0) return alreadySavedResult(workout);
    const snapshot = await snapshotBefore(tx, userId, entries.ids);
    return writeEntries(tx, userId, workout, entries, snapshot);
  });
}

export interface RevisedSession {
  /** Null when the corrections left the workout empty and it was removed. */
  workoutId: string | null;
  /** Achievements the corrected sets earn now (e.g. the real weight is a record). */
  unlocked: UnlockedAchievement[];
  /** Achievements taken back because the sets that earned them changed or are gone. */
  revoked: { code: string; title: string; xp: number }[];
}

/**
 * Guided training mode: corrects sets already saved in a session ("tap a logged set to edit or
 * delete it"), addressed by their client keys, so a retry is harmless (an edit sets the same
 * values again; a set already deleted is ignored). Skill XP follows the sets by itself; the
 * achievements tied to this workout are brought in line with the sets that remain:
 * - records of the edited exercises are re-judged against the bests outside this workout
 *   (stale ones are revoked, new ones awarded);
 * - skill level-ups the remaining XP no longer reaches are revoked (new ones awarded);
 * - missions this workout completed that are no longer complete are revoked;
 * - a workout left without sets or cardio is removed (its achievements cascade).
 */
export async function reviseSessionSets(userId: string, raw: ReviseSessionSetsInput): Promise<RevisedSession> {
  const input = reviseSessionSetsSchema.parse(raw);
  const db = getDb();
  const todayStr = today();
  return db.transaction(async (tx) => {
    const [workout] = await tx
      .select()
      .from(workouts)
      .where(and(eq(workouts.id, input.workoutId), eq(workouts.userId, userId), eq(workouts.source, "app")))
      .for("no key update");
    if (!workout) throw new UserFacingError("Ese entrenamiento ya no existe.");
    if (workout.performedOn < earliestLogDate(todayStr)) {
      throw new UserFacingError(`Ese entrenamiento es de hace más de ${MAX_BACKDATE_DAYS} días: ya no se puede corregir.`);
    }

    const keys = [...new Set([...input.edits.map((e) => e.key), ...input.deletes])];
    const rows = await tx
      .select({ id: strengthSets.id, key: strengthSets.clientKey, exerciseId: strengthSets.exerciseId })
      .from(strengthSets)
      .where(and(eq(strengthSets.workoutId, workout.id), inArray(strengthSets.clientKey, keys)));
    const byKey = new Map(rows.map((r) => [r.key!, r]));
    const deletes = input.deletes.filter((k) => byKey.has(k));
    const edits = input.edits.filter((e) => byKey.has(e.key) && !deletes.includes(e.key));
    if (!edits.length && !deletes.length) return { workoutId: workout.id, unlocked: [], revoked: [] };

    const exerciseIds = [...new Set([...edits.map((e) => byKey.get(e.key)!.exerciseId), ...deletes.map((k) => byKey.get(k)!.exerciseId)])];
    const exerciseRows = await tx.select().from(exercises).where(inArray(exercises.id, exerciseIds));
    const exerciseById = new Map(exerciseRows.map((e) => [e.id, e]));
    const bests = await getPreviousBests(tx, userId, exerciseIds, workout.id);

    // A correction is held to the same plausibility rules as the original log.
    for (const edit of edits) {
      const exercise = exerciseById.get(byKey.get(edit.key)!.exerciseId)!;
      const error = strengthSetError(edit, bests[exercise.id] ?? { maxWeightKg: null, maxE1rm: null }, {
        exerciseName: exercise.name,
        timed: isTimedExercise(exercise),
      });
      if (error) throw new UserFacingError(error);
    }

    // The day's strength XP cap still holds once the edited sets carry their new values.
    if (edits.length) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`log-day:${userId}:${workout.performedOn}`}))`);
      const changed = new Set([...edits.map((e) => byKey.get(e.key)!.id), ...deletes.map((k) => byKey.get(k)!.id)]);
      const saved = await tx
        .select({ id: strengthSets.id, weightKg: strengthSets.weightKg, reps: strengthSets.reps })
        .from(strengthSets)
        .innerJoin(workouts, eq(workouts.id, strengthSets.workoutId))
        .where(and(eq(workouts.userId, userId), eq(workouts.performedOn, workout.performedOn)));
      const day: DayStrengthLoad = {
        setsByExercise: {},
        xp: saved.filter((r) => !changed.has(r.id)).reduce((sum, r) => sum + strengthSetXp(r.weightKg, r.reps), 0),
      };
      const error = dailyStrengthError(day, [], edits.reduce((sum, e) => sum + strengthSetXp(e.weightKg, e.reps), 0));
      if (error) throw new UserFacingError(error);
    }

    const skillXpBefore = await getSkillXp(userId, tx);
    for (const edit of edits) {
      await tx
        .update(strengthSets)
        .set({ weightKg: edit.weightKg, reps: edit.reps, rpe: edit.rpe ?? null })
        .where(eq(strengthSets.id, byKey.get(edit.key)!.id));
    }
    if (deletes.length) {
      await tx.delete(strengthSets).where(inArray(strengthSets.id, deletes.map((k) => byKey.get(k)!.id)));
    }

    const [left] = await tx.execute<{ n: number }>(sql`
      select ((select count(*) from ${strengthSets} where ${strengthSets.workoutId} = ${workout.id})
        + (select count(*) from ${cardioLogs} where ${cardioLogs.workoutId} = ${workout.id}))::int as n
    `);
    const mine = and(eq(achievements.userId, userId), eq(achievements.workoutId, workout.id));
    const summary = { code: achievements.code, title: achievements.title, xp: achievements.xp };
    if (!left?.n) {
      // Nothing left: the session never happened (its achievements go with it).
      const revoked = await tx.select(summary).from(achievements).where(mine);
      await tx.delete(workouts).where(eq(workouts.id, workout.id));
      return { workoutId: null, unlocked: [], revoked };
    }

    // What the corrected sets earn, judged like a fresh log of them.
    const remaining = await tx
      .select({ exerciseId: strengthSets.exerciseId, weightKg: strengthSets.weightKg, reps: strengthSets.reps })
      .from(strengthSets)
      .where(and(eq(strengthSets.workoutId, workout.id), inArray(strengthSets.exerciseId, exerciseIds)));
    const skillXpAfter = await getSkillXp(userId, tx);
    const candidates = detectAchievements({
      strength: exerciseIds.flatMap((id) => {
        const sets = remaining.filter((r) => r.exerciseId === id);
        return sets.length ? [{ exercise: exerciseById.get(id)!, sets }] : [];
      }),
      cardio: [],
      previousBests: bests,
      trainingDays: 0,
      trainingDaysThisWeek: 0,
      weekKey: "",
      skillXpBefore,
      skillXpAfter,
    });
    const recordCodes = new Set(candidates.filter((c) => isPersonalRecordCode(c.code)).map((c) => c.code));

    // Stale records of the edited exercises, and level-ups the remaining XP no longer reaches.
    const tied = await tx.select(summary).from(achievements).where(mine);
    const stale = tied.filter((a) => {
      const [kind, subject, value] = a.code.split(":");
      if ((kind === "pr_weight" || kind === "pr_e1rm") && exerciseIds.includes(subject!)) return !recordCodes.has(a.code);
      return kind === "skill_level" && levelForXp(skillXpAfter[subject as MuscleGroup] ?? 0) < Number(value);
    });
    if (stale.length) await tx.delete(achievements).where(and(mine, inArray(achievements.code, stale.map((a) => a.code))));
    const unlocked = await awardAchievements(tx, userId, candidates, workout.id);

    // Then the missions this workout completed that the corrected week (the workout's own, and
    // today's when that is a later one) no longer completes.
    for (const { weekKey, missions } of await missionWeeksOf(tx, userId, workout.performedOn, todayStr)) {
      const open = new Set(missions.filter((m) => !m.completed).map((m) => missionCode(weekKey, todayStr, m)));
      const reopened = tied.filter((a) => open.has(a.code));
      if (reopened.length) await tx.delete(achievements).where(and(mine, inArray(achievements.code, reopened.map((a) => a.code))));
      stale.push(...reopened);
      unlocked.push(...(await awardAchievements(tx, userId, missionAchievements(weekKey, missions, todayStr), workout.id)));
    }
    return { workoutId: workout.id, unlocked, revoked: stale };
  });
}

export interface DeletedWorkout {
  workoutId: string;
  performedOn: string;
  title: string;
  strengthSets: number;
  cardioEntries: number;
  /** True when only the last log of a multi-log workout (guided session) was removed. */
  partial: boolean;
  /** Exercises whose entries were removed. */
  exercises: string[];
}

/**
 * Undo the most recent log. A log is everything written by one logWorkout /
 * logSessionExercise call (its rows share `logged_at`, the transaction time). If the
 * workout has no other log, the whole workout goes (sets, cardio and achievements
 * cascade); otherwise only that log's rows and the achievements it unlocked are removed.
 * Like a correction, only a workout of the last MAX_BACKDATE_DAYS days can be undone, so
 * repeated undos never walk back into older history.
 */
export async function deleteLastWorkout(userId: string): Promise<DeletedWorkout | null> {
  const db = getDb();
  const todayStr = today();
  return db.transaction(async (tx) => {
    // logged_at travels as text: JS dates would drop the microseconds.
    const [last] = await tx.execute<{ workout_id: string; ts: string }>(sql`
      select logs.workout_id, logs.logged_at::text as ts from (
        select ${strengthSets.workoutId} as workout_id, ${strengthSets.loggedAt} as logged_at from ${strengthSets}
        union all
        select ${cardioLogs.workoutId}, ${cardioLogs.loggedAt} from ${cardioLogs}
      ) logs join ${workouts} w on w.id = logs.workout_id
      where w.user_id = ${userId} and w.source = 'app'
      order by logs.logged_at desc limit 1
    `);
    // Watch imports are never undone here: the next sync would bring them back.
    const mine = and(eq(workouts.userId, userId), eq(workouts.source, "app"));
    const [workout] = last
      ? await tx.select().from(workouts).where(and(eq(workouts.id, last.workout_id), mine))
      : await tx.select().from(workouts).where(mine).orderBy(desc(workouts.createdAt)).limit(1);
    if (!workout) return null;
    if (workout.performedOn < earliestLogDate(todayStr)) {
      throw new UserFacingError(
        `Tu último registro es de hace más de ${MAX_BACKDATE_DAYS} días: ya no se puede deshacer.`,
      );
    }

    const sets = await tx
      .select({ id: strengthSets.id, loggedAt: sql<string>`${strengthSets.loggedAt}::text`, name: exercises.name })
      .from(strengthSets)
      .innerJoin(exercises, eq(exercises.id, strengthSets.exerciseId))
      .where(eq(strengthSets.workoutId, workout.id));
    const logs = await tx
      .select({ id: cardioLogs.id, loggedAt: sql<string>`${cardioLogs.loggedAt}::text`, name: exercises.name })
      .from(cardioLogs)
      .innerJoin(exercises, eq(exercises.id, cardioLogs.exerciseId))
      .where(eq(cardioLogs.workoutId, workout.id));
    const batchSets = last ? sets.filter((s) => s.loggedAt === last.ts) : sets;
    const batchLogs = last ? logs.filter((l) => l.loggedAt === last.ts) : logs;
    const partial = batchSets.length + batchLogs.length < sets.length + logs.length;

    if (partial && last) {
      const ts = sql`${last.ts}::timestamptz`;
      await tx.delete(strengthSets).where(and(eq(strengthSets.workoutId, workout.id), eq(strengthSets.loggedAt, ts)));
      await tx.delete(cardioLogs).where(and(eq(cardioLogs.workoutId, workout.id), eq(cardioLogs.loggedAt, ts)));
      // Achievements carry the time of the log that earned them: the same transaction's now(),
      // or, for a duo awarded from the partner's log, this user's first qualifying log.
      await tx.execute(
        sql`delete from achievements where user_id = ${userId} and workout_id = ${workout.id} and unlocked_at >= ${last.ts}::timestamptz`,
      );
    } else {
      await tx.delete(workouts).where(eq(workouts.id, workout.id));
    }
    return {
      workoutId: workout.id,
      performedOn: workout.performedOn,
      title: workout.title,
      strengthSets: batchSets.length,
      cardioEntries: batchLogs.length,
      partial,
      exercises: [...new Set([...batchSets, ...batchLogs].map((r) => r.name))],
    };
  });
}

export type ExerciseHistory =
  | {
      type: "strength";
      exercise: { id: string; name: string };
      sessions: {
        workoutId: string;
        performedOn: string;
        topWeightKg: number;
        bestE1rm: number;
        totalReps: number;
        sets: { setNumber: number; weightKg: number; reps: number; rpe: number | null }[];
      }[];
    }
  | {
      type: "cardio";
      exercise: { id: string; name: string };
      sessions: {
        workoutId: string;
        performedOn: string;
        durationMin: number;
        speedKmh: number;
        inclinePct: number;
        distanceKm: number | null;
        rpe: number | null;
        avgHeartRate: number | null;
        /** "google_health" = imported from the watch. */
        source: "app" | "google_health";
      }[];
    };

/** History for one exercise, newest first. */
export async function getExerciseHistory(userId: string, exerciseId: string, limit = 10): Promise<ExerciseHistory> {
  const db = getDb();
  const exercise = await requireExercise(userId, exerciseId);
  const ref = { id: exercise.id, name: exercise.name };
  const capped = Math.min(Math.max(1, limit), 100);
  if (exercise.type === "cardio") {
    return { type: "cardio", exercise: ref, sessions: await getCardioSessions(db, userId, exercise.id, capped) };
  }
  const sessions = await getStrengthSessions(db, userId, exercise.id, capped);
  return {
    type: "strength",
    exercise: ref,
    sessions: sessions.map((s) => ({
      workoutId: s.workoutId,
      performedOn: s.performedOn,
      topWeightKg: s.sets.reduce((m, x) => Math.max(m, x.weightKg), 0),
      bestE1rm: round1(s.sets.reduce((m, x) => Math.max(m, epley1RM(x.weightKg, x.reps)), 0)),
      totalReps: s.sets.reduce((m, x) => m + x.reps, 0),
      sets: s.sets,
    })),
  };
}

// ---------------------------------------------------------------------------
// Watch imports (Google Health sync)
// ---------------------------------------------------------------------------

export interface WatchWorkoutImport {
  /** Google Health data point id of the session. */
  externalId: string;
  performedOn: string;
  title: string;
  notes: string;
  /** Cardio session; omitted for a note-only (strength) workout. */
  cardio?: {
    exerciseId: string;
    durationMin: number;
    speedKmh: number;
    distanceKm: number | null;
    avgHeartRate: number | null;
    /** Session end time. */
    loggedAt: Date;
  };
}

/**
 * Imports one watch session as a workout (source google_health) through the same game
 * path as app logs: XP, achievements, weekly missions and the streak. Idempotent: an
 * already imported session (same user and external id) returns null and writes nothing.
 */
export async function importWatchWorkout(userId: string, input: WatchWorkoutImport): Promise<LogWorkoutResult | null> {
  const db = getDb();
  return db.transaction(async (tx) => {
    const entries = await resolveEntries(tx, userId, {
      strength: [],
      cardio: input.cardio
        ? [
            {
              exerciseId: input.cardio.exerciseId,
              durationMin: input.cardio.durationMin,
              speedKmh: input.cardio.speedKmh,
              inclinePct: 0,
              distanceKm: input.cardio.distanceKm,
              avgHeartRate: input.cardio.avgHeartRate,
              source: "google_health",
              externalId: input.externalId,
              loggedAt: input.cardio.loggedAt,
            },
          ]
        : [],
    });
    const snapshot = await snapshotBefore(tx, userId, entries.ids);
    const [workout] = await tx
      .insert(workouts)
      .values({
        userId,
        performedOn: input.performedOn,
        title: input.title || titleFor(entries),
        notes: input.notes,
        source: "google_health",
        externalId: input.externalId,
        deload: await inDeloadWeek(tx, userId, input.performedOn),
      })
      .onConflictDoNothing({ target: [workouts.userId, workouts.source, workouts.externalId] })
      .returning();
    if (!workout) return null;
    return writeEntries(tx, userId, workout, entries, snapshot);
  });
}

/**
 * Links a watch session to the app log that already records it (instead of importing it),
 * so later syncs recognise it. Only rows of this user without a link are touched.
 */
export async function linkWatchSession(
  userId: string,
  target: { kind: "cardio"; cardioLogId: string } | { kind: "workout"; workoutId: string },
  externalId: string,
): Promise<void> {
  const db = getDb();
  if (target.kind === "workout") {
    await db
      .update(workouts)
      .set({ externalId })
      .where(and(eq(workouts.id, target.workoutId), eq(workouts.userId, userId), sql`${workouts.externalId} is null`));
    return;
  }
  await db.execute(sql`
    update ${cardioLogs} c set external_id = ${externalId}
    from ${workouts} w
    where c.id = ${target.cardioLogId} and w.id = c.workout_id and w.user_id = ${userId} and c.external_id is null
  `);
}
