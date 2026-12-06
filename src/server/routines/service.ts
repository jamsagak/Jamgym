import { eq, inArray } from "drizzle-orm";
import { getDb } from "@/db/client";
import { exercises, routines, type RoutineDay } from "@/db/schema";
import { addDays, DAY_NAMES_ES, isoDayOfWeek, isoWeekRange } from "@/domain/dates";
import { GUIDE_IMAGE_PATH_RE } from "@/domain/exerciseGuide";
import { weekDayStatus, type WeekDayStatus } from "@/domain/routineWeek";
import { today } from "../clock";
import { UserFacingError } from "../errors";
import { getRecommendation, type Recommendation } from "../progression/service";
import { createRoutineSchema, type CreateRoutineInput } from "../schemas";
import { getExerciseIdsLoggedOn } from "../workouts/repository";
import { getActiveRoutineRow } from "./repository";

export interface RoutineView {
  id: string;
  name: string;
  /** Calendar date the routine was created (app time zone). */
  startedOn: string;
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
  createdAt,
}: {
  id: string;
  name: string;
  days: RoutineDay[];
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
  const [loggedIds, thumbnails] = await Promise.all([
    getExerciseIdsLoggedOn(getDb(), date),
    thumbnailsFor(day.exercises.map((e) => e.exerciseId)),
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
      recommendation: await getRecommendation(e.exerciseId, { sets: e.sets, repMin: e.repMin, repMax: e.repMax }),
    })),
  );
  return { routineName: routine.name, date, dayName: day.dayName, title: day.title, items };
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
  const thumbnails = await thumbnailsFor(routine.days.flatMap((d) => d.exercises.map((e) => e.exerciseId)));

  // One recommendation per distinct exercise + range, shared by every day that uses it.
  const recommendations = new Map<string, Promise<Recommendation>>();
  const recommend = (e: { exerciseId: string; sets: number; repMin: number; repMax: number }) => {
    const key = `${e.exerciseId}:${e.sets}:${e.repMin}:${e.repMax}`;
    let rec = recommendations.get(key);
    if (!rec) {
      rec = getRecommendation(e.exerciseId, { sets: e.sets, repMin: e.repMin, repMax: e.repMax });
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
  return { routineName: routine.name, weekStart: start, weekEnd: end, days };
}
