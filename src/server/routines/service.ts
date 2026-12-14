import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { cache } from "react";
import { z } from "zod";
import { getDb, type DbExecutor } from "@/db/client";
import { exercises, routines, trainerProfiles, users, type RoutineDay, type RoutineRow } from "@/db/schema";
import { addDays, DAY_NAMES_ES, isoDayOfWeek, isoWeekRange } from "@/domain/dates";
import { exerciseThumbnail } from "@/domain/exerciseMedia";
import {
  mesocycleAnchor,
  mesocyclePhase,
  mesocyclePlan,
  restartedCycleAnchor,
  type MesocyclePhase,
  type MesocycleWeek,
} from "@/domain/periodization";
import {
  addExercise,
  indexOfExercise,
  moveExercise,
  removeExercise,
  renameDay,
  replaceExercise,
  updatePrescription,
  type EditableDay,
  type ExerciseDefaults,
} from "@/domain/routineEdit";
import { planStartDate, weekDayStatus, type WeekDayStatus } from "@/domain/routineWeek";
import { deleteRefusal, isManageable, isSavedRoutine, ROUTINE_ID_RE, ROUTINE_NOT_FOUND, withEditedDay } from "@/domain/savedRoutines";
import type { ExerciseType } from "@/domain/types";
import { today } from "../clock";
import { UserFacingError } from "../errors";
import { ensureProfileRow } from "../athlete/repository";
import { cycleContextOf, getRecommendations, type CycleContext, type Recommendation } from "../progression/service";
import {
  createRoutineSchema,
  editRoutineSchema,
  saveRoutineDaySchema,
  type CreateRoutineInput,
  type EditRoutineInput,
  type SaveRoutineDayInput,
} from "../schemas";
import { exerciseMediaColumns } from "../exercises/media";
import { exerciseVisibleTo } from "../exercises/visibility";
import { getExerciseIdsLoggedBetween, getExerciseIdsLoggedOn } from "../workouts/repository";
import { activation, deactivation, getActiveRoutineRow, keepFinishedPeriod, routineStartedOn } from "./repository";

export interface RoutineView {
  id: string;
  name: string;
  /** Calendar date the routine became the active one (app time zone): created, or activated again. */
  startedOn: string;
  /** Monday the current run of 4-week mesocycles is counted from. */
  cycleAnchor: string;
  days: (Omit<RoutineDay, "exercises"> & {
    dayName: string;
    exercises: (RoutineDay["exercises"][number] & { exerciseName: string })[];
  })[];
}

/** Every id must be an exercise the user can use (global or their own). */
async function assertExercisesExist(userId: string, ids: string[]): Promise<void> {
  const unique = [...new Set(ids)];
  if (!unique.length) return;
  const found = await getDb()
    .select({ id: exercises.id })
    .from(exercises)
    .where(and(inArray(exercises.id, unique), exerciseVisibleTo(userId)));
  if (found.length !== unique.length) {
    const missing = unique.filter((id) => !found.some((f) => f.id === id));
    throw new UserFacingError(`Algunos ejercicios no existen: ${missing.join(", ")}`);
  }
}

/** Creates a routine. When `activate` is true (default) it becomes the user's only active routine. */
export async function createRoutine(userId: string, raw: CreateRoutineInput): Promise<RoutineView> {
  const input = createRoutineSchema.parse(raw);
  const db = getDb();
  await assertExercisesExist(userId, input.days.flatMap((d) => d.exercises.map((e) => e.exerciseId)));

  const days = [...input.days].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
  const routine = await db.transaction(async (tx) => {
    if (input.activate) {
      await tx
        .update(routines)
        .set(deactivation())
        .where(and(eq(routines.userId, userId), eq(routines.active, true)));
    }
    const [row] = await tx.insert(routines).values({ userId, name: input.name, active: input.activate, days }).returning();
    if (!row) throw new Error("Routine insert returned no row");
    return row;
  });
  return toView(routine);
}

async function toView({
  id,
  name,
  days,
  cycleStartDate,
  activatedAt,
  createdAt,
}: {
  id: string;
  name: string;
  days: RoutineDay[];
  cycleStartDate: string | null;
  activatedAt: Date | null;
  createdAt: Date;
}): Promise<RoutineView> {
  const db = getDb();
  const ids = [...new Set(days.flatMap((d) => d.exercises.map((e) => e.exerciseId)))];
  const rows = ids.length
    ? await db.select({ id: exercises.id, name: exercises.name }).from(exercises).where(inArray(exercises.id, ids))
    : [];
  const names = new Map(rows.map((r) => [r.id, r.name]));
  return {
    id,
    name,
    startedOn: routineStartedOn({ activatedAt, createdAt }),
    cycleAnchor: mesocycleAnchor({ cycleStartDate, routineStartedOn: routineStartedOn({ activatedAt, createdAt }) }),
    days: days.map((d) => ({
      ...d,
      dayName: DAY_NAMES_ES[d.dayOfWeek] ?? "",
      exercises: d.exercises.map((e) => ({ ...e, exerciseName: names.get(e.exerciseId) ?? "Ejercicio eliminado" })),
    })),
  };
}

/** Where an exercise sits in the active routine, with the prescription the routine gives it. */
export interface RoutineExercisePlace {
  sets: number;
  repMin: number;
  repMax: number;
  dayOfWeek: number;
  dayName: string;
  /** The next date it is trained (today when today's day has it). */
  date: string;
}

/**
 * The routine day that trains `exerciseId` next: today's day first, else the next one in the
 * coming week. Null without an active routine or when the routine does not include it.
 */
export async function findRoutineExercise(userId: string, exerciseId: string, date: string = today()): Promise<RoutineExercisePlace | null> {
  const routine = await getActiveRoutine(userId);
  if (!routine) return null;
  for (let i = 0; i < 7; i++) {
    const on = addDays(date, i);
    const day = routine.days.find((d) => d.dayOfWeek === isoDayOfWeek(on));
    const found = day?.exercises.find((e) => e.exerciseId === exerciseId);
    if (day && found) {
      return { sets: found.sets, repMin: found.repMin, repMax: found.repMax, dayOfWeek: day.dayOfWeek, dayName: day.dayName, date: on };
    }
  }
  return null;
}

/** Memoised per page render (React cache()): Hoy's plan, routine card and the week plan share one load. */
export const getActiveRoutine = cache(async (userId: string): Promise<RoutineView | null> => {
  const row = await getActiveRoutineRow(getDb(), userId);
  return row ? toView(row) : null;
});

// ---------------------------------------------------------------------------
// Editing a day of the active routine (manual editor, guided player and coach)
// ---------------------------------------------------------------------------

export type RoutineDayView = RoutineView["days"][number];

/**
 * Saves one edited day of the active routine. Only that day's title and exercises
 * change: the routine row (id, name, created_at, cycle_start_date) stays, so the
 * mesocycle keeps its anchor and history keeps its context.
 */
export async function saveRoutineDay(userId: string, raw: SaveRoutineDayInput): Promise<RoutineView> {
  const input = saveRoutineDaySchema.parse(raw);
  await assertExercisesExist(userId, input.exercises.map((e) => e.exerciseId));
  const row = await getDb().transaction(async (tx) => {
    const routine = await getActiveRoutineRow(tx, userId);
    if (!routine) throw new UserFacingError("No hay una rutina activa: crea una antes de editarla.");
    if (input.routineId && input.routineId !== routine.id) {
      throw new UserFacingError("Tu rutina cambió mientras la editabas. Vuelve a abrirla y repite los cambios.");
    }
    if (!routine.days.some((d) => d.dayOfWeek === input.dayOfWeek)) {
      throw new UserFacingError(`El ${DAY_NAMES_ES[input.dayOfWeek]?.toLowerCase() ?? "día"} no tiene entrenamiento en tu rutina.`);
    }
    const days = routine.days.map((d) =>
      d.dayOfWeek === input.dayOfWeek ? { dayOfWeek: d.dayOfWeek, title: input.title, exercises: input.exercises } : d,
    );
    const [updated] = await tx
      .update(routines)
      .set({ days })
      .where(and(eq(routines.id, routine.id), eq(routines.userId, userId)))
      .returning();
    if (!updated) throw new Error("Routine update returned no row");
    return updated;
  });
  return toView(row);
}

export interface RoutineEditResult {
  routineId: string;
  day: RoutineDayView;
}

/** One coach edit (replace / remove / add / move / update / rename) on a day of the active routine. */
export async function editRoutineDay(userId: string, raw: EditRoutineInput): Promise<RoutineEditResult> {
  const input = editRoutineSchema.parse(raw);
  const db = getDb();
  const routine = await getActiveRoutineRow(db, userId);
  if (!routine) throw new UserFacingError("No hay una rutina activa: crea una antes de editarla.");
  const stored = routine.days.find((d) => d.dayOfWeek === input.dayOfWeek);
  if (!stored) throw new UserFacingError(`El ${DAY_NAMES_ES[input.dayOfWeek]?.toLowerCase() ?? "día"} no tiene entrenamiento en tu rutina.`);

  const ids = [input.exerciseId, input.newExerciseId].filter((id): id is string => !!id);
  const rows = ids.length
    ? await db
        .select({
          id: exercises.id,
          type: exercises.type,
          repMin: exercises.repMin,
          repMax: exercises.repMax,
          targetSets: exercises.targetSets,
          archived: exercises.archived,
        })
        .from(exercises)
        .where(and(inArray(exercises.id, ids), exerciseVisibleTo(userId)))
    : [];
  const typeOf = (id: string): ExerciseType => rows.find((r) => r.id === id)?.type ?? "strength";
  const incoming = (): ExerciseDefaults => {
    const row = rows.find((r) => r.id === input.newExerciseId);
    if (!row || row.archived) throw new UserFacingError("No encontré el ejercicio nuevo: búscalo con find_exercise.");
    return row;
  };
  const prescription = { sets: input.sets, repMin: input.repMin, repMax: input.repMax };
  const hasPrescription = Object.values(prescription).some((v) => v !== undefined);

  let day: EditableDay = { dayOfWeek: stored.dayOfWeek, title: stored.title, exercises: stored.exercises };
  switch (input.operation) {
    case "replace": {
      const index = indexOfExercise(day, input.exerciseId!);
      day = replaceExercise(day, index, incoming(), typeOf(input.exerciseId!));
      if (hasPrescription) day = updatePrescription(day, index, prescription);
      break;
    }
    case "remove":
      day = removeExercise(day, indexOfExercise(day, input.exerciseId!));
      break;
    case "add": {
      const next = incoming();
      const position = input.position === undefined ? day.exercises.length : input.position - 1;
      day = addExercise(day, next, position);
      if (hasPrescription) day = updatePrescription(day, indexOfExercise(day, next.id), prescription);
      break;
    }
    case "move":
      day = moveExercise(day, indexOfExercise(day, input.exerciseId!), input.position! - 1);
      break;
    case "update":
      day = updatePrescription(day, indexOfExercise(day, input.exerciseId!), prescription);
      break;
    case "rename":
      day = renameDay(day, input.title!);
      break;
  }

  const view = await saveRoutineDay(userId, { routineId: routine.id, dayOfWeek: day.dayOfWeek, title: day.title, exercises: day.exercises });
  return { routineId: view.id, day: view.days.find((d) => d.dayOfWeek === day.dayOfWeek)! };
}

// ---------------------------------------------------------------------------
// Mesocycle (planned 4-week periodization)
// ---------------------------------------------------------------------------

export interface CycleStatus {
  /** Phase of the week that contains the requested date. */
  current: MesocyclePhase;
  /** The four weeks of a cycle for the athlete's experience (for the plan sheet). */
  weeks: MesocycleWeek[];
}

function cycleStatus(cycle: CycleContext, anchorDate: string, date: string): CycleStatus {
  return {
    current: mesocyclePhase({ anchorDate, date, experience: cycle.experience, starter: cycle.starter }),
    weeks: mesocyclePlan(cycle.experience),
  };
}

/** Current mesocycle phase of the active routine, or null without one. */
export async function getCycleStatus(userId: string, date: string = today()): Promise<CycleStatus | null> {
  const db = getDb();
  const [routine, profile] = await Promise.all([getActiveRoutineRow(db, userId), ensureProfileRow(db, userId)]);
  if (!routine) return null;
  const startedOn = routineStartedOn(routine);
  const anchor = mesocycleAnchor({ cycleStartDate: routine.cycleStartDate, routineStartedOn: startedOn });
  return cycleStatus(cycleContextOf(profile, { cycleAnchor: anchor, startedOn }, date), anchor, date);
}

/** Restarts the 4-week cycle of the active routine: this week (Monday) becomes week 1 "Inicio". */
export async function restartCycle(userId: string, date: string = today()): Promise<CycleStatus> {
  const db = getDb();
  const routine = await getActiveRoutineRow(db, userId);
  if (!routine) throw new UserFacingError("No hay una rutina activa: crea una antes de reiniciar el ciclo.");
  const anchor = restartedCycleAnchor(date);
  await db
    .update(routines)
    .set({ cycleStartDate: anchor })
    .where(and(eq(routines.id, routine.id), eq(routines.userId, userId)));
  const profile = await ensureProfileRow(db, userId);
  return cycleStatus(cycleContextOf(profile, { cycleAnchor: anchor, startedOn: routineStartedOn(routine) }, date), anchor, date);
}

async function cycleContextFor(userId: string, routine: RoutineView): Promise<CycleContext> {
  const profile = await ensureProfileRow(getDb(), userId);
  return cycleContextOf(profile, routine);
}

export interface TodayPlanItem {
  exerciseId: string;
  exerciseName: string;
  /** List thumbnail URL (exerciseThumbnail: uploaded demo or guide illustration), or null. */
  thumbnail: string | null;
  sets: number;
  repMin: number;
  repMax: number;
  doneToday: boolean;
  recommendation: Recommendation;
}

export interface TodayPlan {
  routineName: string;
  date: string;
  dayName: string;
  title: string;
  /** This week's mesocycle phase. */
  phase: MesocyclePhase;
  items: TodayPlanItem[];
}

/** List thumbnail URL per exercise (uploaded demo or guide illustration; UI only, not sent to the coach). */
async function thumbnailsFor(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await getDb()
    .select({ id: exercises.id, ...exerciseMediaColumns })
    .from(exercises)
    .where(inArray(exercises.id, [...new Set(ids)]));
  const map = new Map<string, string>();
  for (const row of rows) {
    const thumbnail = exerciseThumbnail(row);
    if (thumbnail) map.set(row.id, thumbnail);
  }
  return map;
}

/** Today's routine day with a recommendation per exercise, or null on rest days / no routine. */
export async function getTodayPlan(userId: string, date: string = today()): Promise<TodayPlan | null> {
  const routine = await getActiveRoutine(userId);
  if (!routine) return null;
  const day = routine.days.find((d) => d.dayOfWeek === isoDayOfWeek(date));
  if (!day) return null;
  const [loggedIds, thumbnails, cycle] = await Promise.all([
    getExerciseIdsLoggedOn(getDb(), userId, date),
    thumbnailsFor(day.exercises.map((e) => e.exerciseId)),
    cycleContextFor(userId, routine),
  ]);
  const logged = new Set(loggedIds);
  const recommendations = await getRecommendations(
    userId,
    day.exercises.map((e) => ({ exerciseId: e.exerciseId, override: { sets: e.sets, repMin: e.repMin, repMax: e.repMax } })),
    { date, cycle },
  );
  const items = day.exercises.map((e, i) => ({
    exerciseId: e.exerciseId,
    exerciseName: e.exerciseName,
    thumbnail: thumbnails.get(e.exerciseId) ?? null,
    sets: e.sets,
    repMin: e.repMin,
    repMax: e.repMax,
    doneToday: logged.has(e.exerciseId),
    recommendation: recommendations[i]!,
  }));
  const phase = mesocyclePhase({ anchorDate: routine.cycleAnchor, date, experience: cycle.experience, starter: cycle.starter });
  return { routineName: routine.name, date, dayName: day.dayName, title: day.title, phase, items };
}

export interface WeekPlanDay {
  dayOfWeek: number;
  dayName: string;
  date: string;
  isToday: boolean;
  status: WeekDayStatus;
  /** Null on rest days. */
  title: string | null;
  items: TodayPlanItem[];
}

export interface WeekPlan {
  routineName: string;
  weekStart: string;
  weekEnd: string;
  /** Mesocycle phase of the displayed week, plus the 4-week plan. */
  cycle: CycleStatus;
  days: WeekPlanDay[];
  /** Days before this date were not part of the routine: they never count as planned. */
  routineStartedOn: string;
  /** The routine's first training day while it is still ahead (see planStartDate); else null. */
  planStartsOn: string | null;
}

/**
 * The active routine laid out on the ISO week (Monday → Sunday) that contains
 * `weekOf`, with the engine's recommendation for every exercise and what was
 * already logged each day. `date` is the real today, used for the day statuses.
 */
export async function getWeekPlan(userId: string, date: string = today(), weekOf: string = date): Promise<WeekPlan | null> {
  const routine = await getActiveRoutine(userId);
  if (!routine) return null;
  const db = getDb();
  const { start, end } = isoWeekRange(weekOf);
  // The displayed week's phase drives the prescriptions (e.g. next week's deload).
  const phaseDate = start <= date && date <= end ? date : start;
  // One recommendation per distinct exercise + range, shared by every day that uses it.
  const keyOf = (e: { exerciseId: string; sets: number; repMin: number; repMax: number }) =>
    `${e.exerciseId}:${e.sets}:${e.repMin}:${e.repMax}`;
  const distinct = [...new Map(routine.days.flatMap((d) => d.exercises).map((e) => [keyOf(e), e] as const)).values()];
  // Only days up to today can have logs.
  const loggedUntil = date < end ? date : end;

  const [thumbnails, cycle, loggedByDate] = await Promise.all([
    thumbnailsFor(routine.days.flatMap((d) => d.exercises.map((e) => e.exerciseId))),
    cycleContextFor(userId, routine),
    start <= loggedUntil ? getExerciseIdsLoggedBetween(db, userId, start, loggedUntil) : Promise.resolve(new Map<string, string[]>()),
  ]);
  const recommendationList = await getRecommendations(
    userId,
    distinct.map((e) => ({ exerciseId: e.exerciseId, override: { sets: e.sets, repMin: e.repMin, repMax: e.repMax } })),
    { date: phaseDate, cycle },
  );
  const recommendations = new Map(distinct.map((e, i) => [keyOf(e), recommendationList[i]!]));

  const days = [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek): WeekPlanDay => {
    const dayDate = addDays(start, dayOfWeek - 1);
    const day = routine.days.find((d) => d.dayOfWeek === dayOfWeek);
    const logged = day && dayDate <= date ? new Set(loggedByDate.get(dayDate)) : new Set<string>();
    const items = day
      ? day.exercises.map((e) => ({
          exerciseId: e.exerciseId,
          exerciseName: e.exerciseName,
          thumbnail: thumbnails.get(e.exerciseId) ?? null,
          sets: e.sets,
          repMin: e.repMin,
          repMax: e.repMax,
          doneToday: logged.has(e.exerciseId),
          recommendation: recommendations.get(keyOf(e))!,
        }))
      : [];
    return {
      dayOfWeek,
      dayName: DAY_NAMES_ES[dayOfWeek] ?? "",
      date: dayDate,
      isToday: dayDate === date,
      status: weekDayStatus({
        date: dayDate,
        today: date,
        plannedExercises: items.length,
        loggedExercises: items.filter((i) => i.doneToday).length,
        routineStartedOn: routine.startedOn,
      }),
      title: day?.title ?? null,
      items,
    };
  });
  return {
    routineName: routine.name,
    weekStart: start,
    weekEnd: end,
    cycle: cycleStatus(cycle, routine.cycleAnchor, phaseDate),
    days,
    routineStartedOn: routine.startedOn,
    planStartsOn: planStartDate({ scheduledDays: routine.days.map((d) => d.dayOfWeek), routineStartedOn: routine.startedOn, today: date }),
  };
}

// ---------------------------------------------------------------------------
// Saved (inactive) routines: e.g. a friend's routine kept as a copy
// ---------------------------------------------------------------------------

export interface SavedRoutine {
  id: string;
  name: string;
  createdOn: string;
  days: number;
  /** Username of the friend it was copied from (null when not a copy or the account is gone). */
  copiedFrom: string | null;
  /** Prepared by a trainer (source "trainer"). */
  fromTrainer: boolean;
  /** That trainer's name, when known (null: not a trainer routine, or the name is gone). */
  trainerName: string | null;
}

const copiedFromUser = alias(users, "copied_from_user");
const assignedByUser = alias(users, "assigned_by_user");

/**
 * Inactive routines the person owns (accepted ones: trainer proposals waiting for an answer or
 * rejected are left out). Deleted ones (archived_at) are left out too.
 */
export async function listSavedRoutines(userId: string, limit = 10): Promise<SavedRoutine[]> {
  const rows = await getDb()
    .select({
      id: routines.id,
      name: routines.name,
      days: routines.days,
      createdAt: routines.createdAt,
      copiedFrom: copiedFromUser.username,
      source: routines.source,
      trainerName: sql<string | null>`coalesce(${trainerProfiles.displayName}, ${assignedByUser.name})`,
    })
    .from(routines)
    .leftJoin(copiedFromUser, eq(copiedFromUser.id, routines.copiedFromUserId))
    .leftJoin(assignedByUser, eq(assignedByUser.id, routines.assignedByUserId))
    .leftJoin(trainerProfiles, eq(trainerProfiles.userId, routines.assignedByUserId))
    .where(and(eq(routines.userId, userId), eq(routines.active, false), eq(routines.status, "accepted"), isNull(routines.archivedAt)))
    .orderBy(desc(routines.createdAt))
    .limit(limit);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    createdOn: today(r.createdAt),
    days: r.days.length,
    copiedFrom: r.copiedFrom,
    fromTrainer: r.source === "trainer",
    trainerName: r.source === "trainer" ? r.trainerName : null,
  }));
}

/**
 * Who prepared the active routine, when a trainer did: `{ name }` (name null when the
 * trainer account or its name is gone; the UI then says just "tu entrenador"), else null.
 */
export async function getActiveRoutineTrainer(userId: string): Promise<{ name: string | null } | null> {
  const [row] = await getDb()
    .select({ source: routines.source, name: sql<string | null>`coalesce(${trainerProfiles.displayName}, ${users.name})` })
    .from(routines)
    .leftJoin(users, eq(users.id, routines.assignedByUserId))
    .leftJoin(trainerProfiles, eq(trainerProfiles.userId, routines.assignedByUserId))
    .where(and(eq(routines.userId, userId), eq(routines.active, true)))
    .limit(1);
  if (!row || row.source !== "trainer") return null;
  return { name: row.name };
}

/**
 * Makes one of the user's saved routines the active one. It starts a new 4-week
 * mesocycle this week (as a new routine would); the previous active routine is kept. The
 * routine's own earlier active period is kept in routine_periods, so the streak still follows it.
 */
export async function activateSavedRoutine(userId: string, routineId: string, date: string = today()): Promise<RoutineView> {
  if (!ROUTINE_ID_RE.test(String(routineId))) throw new UserFacingError(ROUTINE_NOT_FOUND);
  const row = await getDb().transaction(async (tx) => {
    // Locked: a delete of the same routine waits, so a deleted routine is never made active.
    const [target] = await tx
      .select({ id: routines.id })
      .from(routines)
      .where(and(eq(routines.id, routineId), eq(routines.userId, userId), eq(routines.status, "accepted"), isNull(routines.archivedAt)))
      .limit(1)
      .for("update");
    if (!target) throw new UserFacingError(ROUTINE_NOT_FOUND);
    await tx
      .update(routines)
      .set(deactivation())
      .where(and(eq(routines.userId, userId), eq(routines.active, true)));
    // Read after the deactivation: re-activating the active routine closes its current period too.
    const [previous] = await tx.select().from(routines).where(eq(routines.id, routineId)).limit(1);
    if (previous) await keepFinishedPeriod(tx, previous);
    const [updated] = await tx
      .update(routines)
      .set({ ...activation(), cycleStartDate: restartedCycleAnchor(date) })
      .where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
      .returning();
    if (!updated) throw new Error("Routine update returned no row");
    return updated;
  });
  return toView(row);
}

// ---------------------------------------------------------------------------
// Managing the person's own routines: open, rename, edit a day, delete (soft)
// ---------------------------------------------------------------------------

/** One of the person's own routines, for its page and the saved-routine day editor. */
export interface OwnRoutineView extends RoutineView {
  /** It is the active routine (its page then sends to /rutina). */
  active: boolean;
  /** Inactive, accepted and not deleted: listed in "Rutinas guardadas". */
  saved: boolean;
}

/** The person's routine `routineId` (any status), locked until the transaction ends, or null. */
async function lockOwnRoutine(tx: DbExecutor, userId: string, routineId: string): Promise<RoutineRow | null> {
  const [row] = await tx
    .select()
    .from(routines)
    .where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
    .limit(1)
    .for("update");
  return row ?? null;
}

/**
 * The person's own routine `routineId` (accepted and not deleted), or null: someone else's
 * routine, a trainer proposal and a deleted routine all read as missing.
 */
export async function getOwnRoutine(userId: string, routineId: string): Promise<OwnRoutineView | null> {
  if (!ROUTINE_ID_RE.test(String(routineId))) return null;
  const [row] = await getDb()
    .select()
    .from(routines)
    .where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
    .limit(1);
  if (!isManageable(row)) return null;
  return { ...(await toView(row)), active: row.active, saved: isSavedRoutine(row) };
}

const renameRoutineSchema = z.object({ name: createRoutineSchema.shape.name });

/** Renames one of the person's own routines (saved or active). Same name rules as a new routine. */
export async function renameRoutine(userId: string, routineId: string, rawName: string): Promise<{ id: string; name: string }> {
  const { name } = renameRoutineSchema.parse({ name: rawName });
  if (!ROUTINE_ID_RE.test(String(routineId))) throw new UserFacingError(ROUTINE_NOT_FOUND);
  const [updated] = await getDb()
    .update(routines)
    .set({ name })
    .where(and(eq(routines.id, routineId), eq(routines.userId, userId), eq(routines.status, "accepted"), isNull(routines.archivedAt)))
    .returning({ id: routines.id, name: routines.name });
  if (!updated) throw new UserFacingError(ROUTINE_NOT_FOUND);
  return updated;
}

/**
 * Saves one edited day of one of the person's own routines, by id (a saved routine, or the
 * active one). Like saveRoutineDay, only that day changes: dates and mesocycle stay.
 */
export async function saveOwnRoutineDay(userId: string, routineId: string, raw: SaveRoutineDayInput): Promise<RoutineView> {
  if (!ROUTINE_ID_RE.test(String(routineId))) throw new UserFacingError(ROUTINE_NOT_FOUND);
  const input = saveRoutineDaySchema.parse({ ...raw, routineId });
  await assertExercisesExist(userId, input.exercises.map((e) => e.exerciseId));
  const row = await getDb().transaction(async (tx) => {
    const routine = await lockOwnRoutine(tx, userId, routineId);
    if (!isManageable(routine)) throw new UserFacingError(ROUTINE_NOT_FOUND);
    const days = withEditedDay(routine.days, { dayOfWeek: input.dayOfWeek, title: input.title, exercises: input.exercises });
    if (!days) throw new UserFacingError(`El ${DAY_NAMES_ES[input.dayOfWeek]?.toLowerCase() ?? "día"} no tiene entrenamiento en esta rutina.`);
    const [updated] = await tx
      .update(routines)
      .set({ days })
      .where(and(eq(routines.id, routine.id), eq(routines.userId, userId)))
      .returning();
    if (!updated) throw new Error("Routine update returned no row");
    return updated;
  });
  return toView(row);
}

/**
 * Deletes a saved routine (soft delete): it leaves "Rutinas guardadas" and can never be active
 * again, but the row stays, so its past active periods (its own columns and routine_periods)
 * keep counting for the streak. The active routine and trainer proposals cannot be deleted here.
 */
export async function deleteSavedRoutine(userId: string, routineId: string): Promise<void> {
  if (!ROUTINE_ID_RE.test(String(routineId))) throw new UserFacingError(ROUTINE_NOT_FOUND);
  await getDb().transaction(async (tx) => {
    const refusal = deleteRefusal(await lockOwnRoutine(tx, userId, routineId));
    if (refusal) throw new UserFacingError(refusal);
    await tx
      .update(routines)
      .set({ archivedAt: new Date() })
      .where(and(eq(routines.id, routineId), eq(routines.userId, userId), eq(routines.active, false)));
  });
}
