import { eq, inArray } from "drizzle-orm";
import { getDb } from "@/db/client";
import { exercises, routines, type RoutineDay } from "@/db/schema";
import { addDays, DAY_NAMES_ES, isoDayOfWeek, isoWeekRange } from "@/domain/dates";
import { GUIDE_IMAGE_PATH_RE } from "@/domain/exerciseGuide";
import {
  mesocycleAnchor,
  mesocyclePhase,
  mesocyclePlan,
  restartedCycleAnchor,
  type MesocyclePhase,
  type MesocycleWeek,
} from "@/domain/periodization";
import { weekDayStatus, type WeekDayStatus } from "@/domain/routineWeek";
import { today } from "../clock";
import { UserFacingError } from "../errors";
import { ensureProfileRow } from "../athlete/repository";
import { getRecommendation, type CycleContext, type Recommendation } from "../progression/service";
import { createRoutineSchema, type CreateRoutineInput } from "../schemas";
import { getExerciseIdsLoggedOn } from "../workouts/repository";
import { getActiveRoutineRow } from "./repository";

export interface RoutineView {
  id: string;
  name: string;
  /** Calendar date the routine was created (app time zone). */
  startedOn: string;
  /** Monday the current run of 4-week mesocycles is counted from. */
  cycleAnchor: string;
  days: (Omit<RoutineDay, "exercises"> & {
    dayName: string;
    exercises: (RoutineDay["exercises"][number] & { exerciseName: string })[];
  })[];
}

/** Creates a routine. When `activate` is true (default) it becomes the only active routine. */
export async function createRoutine(raw: CreateRoutineInput): Promise<RoutineView> {
  const input = createRoutineSchema.parse(raw);
  const db = getDb();
  const ids = [...new Set(input.days.flatMap((d) => d.exercises.map((e) => e.exerciseId)))];
  const found = await db.select({ id: exercises.id }).from(exercises).where(inArray(exercises.id, ids));
  if (found.length !== ids.length) {
    const missing = ids.filter((id) => !found.some((f) => f.id === id));
    throw new UserFacingError(`Algunos ejercicios no existen: ${missing.join(", ")}`);
  }

  const days = [...input.days].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
  const routine = await db.transaction(async (tx) => {
    if (input.activate) await tx.update(routines).set({ active: false }).where(eq(routines.active, true));
    const [row] = await tx.insert(routines).values({ name: input.name, active: input.activate, days }).returning();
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
  createdAt,
}: {
  id: string;
  name: string;
  days: RoutineDay[];
  cycleStartDate: string | null;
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
    startedOn: today(createdAt),
    cycleAnchor: mesocycleAnchor({ cycleStartDate, routineStartedOn: today(createdAt) }),
    days: days.map((d) => ({
      ...d,
      dayName: DAY_NAMES_ES[d.dayOfWeek] ?? "",
      exercises: d.exercises.map((e) => ({ ...e, exerciseName: names.get(e.exerciseId) ?? "Ejercicio eliminado" })),
    })),
  };
}

export async function getActiveRoutine(): Promise<RoutineView | null> {
  const row = await getActiveRoutineRow(getDb());
  return row ? toView(row) : null;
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

function cycleStatus(anchorDate: string, experience: CycleContext["experience"], date: string): CycleStatus {
  return { current: mesocyclePhase({ anchorDate, date, experience }), weeks: mesocyclePlan(experience) };
}

/** Current mesocycle phase of the active routine, or null without one. */
export async function getCycleStatus(date: string = today()): Promise<CycleStatus | null> {
  const db = getDb();
  const [routine, profile] = await Promise.all([getActiveRoutineRow(db), ensureProfileRow(db)]);
  if (!routine) return null;
  const anchor = mesocycleAnchor({ cycleStartDate: routine.cycleStartDate, routineStartedOn: today(routine.createdAt) });
  return cycleStatus(anchor, profile.experience, date);
}

/** Restarts the 4-week cycle of the active routine: this week (Monday) becomes week 1 "Inicio". */
export async function restartCycle(date: string = today()): Promise<CycleStatus> {
  const db = getDb();
  const routine = await getActiveRoutineRow(db);
  if (!routine) throw new UserFacingError("No hay una rutina activa: crea una antes de reiniciar el ciclo.");
  const anchor = restartedCycleAnchor(date);
  await db.update(routines).set({ cycleStartDate: anchor }).where(eq(routines.id, routine.id));
  const profile = await ensureProfileRow(db);
  return cycleStatus(anchor, profile.experience, date);
}

async function cycleContextFor(routine: RoutineView): Promise<CycleContext> {
  const profile = await ensureProfileRow(getDb());
  return { anchorDate: routine.cycleAnchor, experience: profile.experience };
}

export interface TodayPlanItem {
  exerciseId: string;
  exerciseName: string;
  /** First guide image path (dataset-relative) for the list thumbnail, or null. */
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

/** First valid guide image per exercise, for list thumbnails (UI only; not sent to the coach). */
async function thumbnailsFor(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await getDb()
    .select({ id: exercises.id, guideImages: exercises.guideImages })
    .from(exercises)
    .where(inArray(exercises.id, [...new Set(ids)]));
  const map = new Map<string, string>();
  for (const row of rows) {
    const first = row.guideImages?.find((path) => GUIDE_IMAGE_PATH_RE.test(path));
    if (first) map.set(row.id, first);
  }
  return map;
}

/** Today's routine day with a recommendation per exercise, or null on rest days / no routine. */
export async function getTodayPlan(date: string = today()): Promise<TodayPlan | null> {
  const routine = await getActiveRoutine();
  if (!routine) return null;
  const day = routine.days.find((d) => d.dayOfWeek === isoDayOfWeek(date));
  if (!day) return null;
  const [loggedIds, thumbnails, cycle] = await Promise.all([
    getExerciseIdsLoggedOn(getDb(), date),
    thumbnailsFor(day.exercises.map((e) => e.exerciseId)),
    cycleContextFor(routine),
  ]);
  const logged = new Set(loggedIds);
  const items = await Promise.all(
    day.exercises.map(async (e) => ({
      exerciseId: e.exerciseId,
      exerciseName: e.exerciseName,
      thumbnail: thumbnails.get(e.exerciseId) ?? null,
      sets: e.sets,
      repMin: e.repMin,
      repMax: e.repMax,
      doneToday: logged.has(e.exerciseId),
      recommendation: await getRecommendation(e.exerciseId, { sets: e.sets, repMin: e.repMin, repMax: e.repMax }, { date, cycle }),
    })),
  );
  const phase = mesocyclePhase({ anchorDate: routine.cycleAnchor, date, experience: cycle.experience });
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
}

/**
 * The active routine laid out on the ISO week (Monday → Sunday) that contains
 * `weekOf`, with the engine's recommendation for every exercise and what was
 * already logged each day. `date` is the real today, used for the day statuses.
 */
export async function getWeekPlan(date: string = today(), weekOf: string = date): Promise<WeekPlan | null> {
  const routine = await getActiveRoutine();
  if (!routine) return null;
  const db = getDb();
  const { start, end } = isoWeekRange(weekOf);
  const [thumbnails, cycle] = await Promise.all([
    thumbnailsFor(routine.days.flatMap((d) => d.exercises.map((e) => e.exerciseId))),
    cycleContextFor(routine),
  ]);
  // The displayed week's phase drives the prescriptions (e.g. next week's deload).
  const phaseDate = start <= date && date <= end ? date : start;

  // One recommendation per distinct exercise + range, shared by every day that uses it.
  const recommendations = new Map<string, Promise<Recommendation>>();
  const recommend = (e: { exerciseId: string; sets: number; repMin: number; repMax: number }) => {
    const key = `${e.exerciseId}:${e.sets}:${e.repMin}:${e.repMax}`;
    let rec = recommendations.get(key);
    if (!rec) {
      rec = getRecommendation(e.exerciseId, { sets: e.sets, repMin: e.repMin, repMax: e.repMax }, { date: phaseDate, cycle });
      recommendations.set(key, rec);
    }
    return rec;
  };

  const days = await Promise.all(
    [1, 2, 3, 4, 5, 6, 7].map(async (dayOfWeek): Promise<WeekPlanDay> => {
      const dayDate = addDays(start, dayOfWeek - 1);
      const day = routine.days.find((d) => d.dayOfWeek === dayOfWeek);
      const logged = day && dayDate <= date ? new Set(await getExerciseIdsLoggedOn(db, dayDate)) : new Set<string>();
      const items = day
        ? await Promise.all(
            day.exercises.map(async (e) => ({
              exerciseId: e.exerciseId,
              exerciseName: e.exerciseName,
              thumbnail: thumbnails.get(e.exerciseId) ?? null,
              sets: e.sets,
              repMin: e.repMin,
              repMax: e.repMax,
              doneToday: logged.has(e.exerciseId),
              recommendation: await recommend(e),
            })),
          )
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
    }),
  );
  return {
    routineName: routine.name,
    weekStart: start,
    weekEnd: end,
    cycle: cycleStatus(routine.cycleAnchor, cycle.experience, phaseDate),
    days,
  };
}
