import { eq, inArray } from "drizzle-orm";
import { getDb } from "@/db/client";
import { exercises, routines, type RoutineDay } from "@/db/schema";
import { DAY_NAMES_ES, isoDayOfWeek } from "@/domain/dates";
import { today } from "../clock";
import { UserFacingError } from "../errors";
import { getRecommendation, type Recommendation } from "../progression/service";
import { createRoutineSchema, type CreateRoutineInput } from "../schemas";
import { getExerciseIdsLoggedOn } from "../workouts/repository";
import { getActiveRoutineRow } from "./repository";

export interface RoutineView {
  id: string;
  name: string;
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
  return toView(routine.id, routine.name, routine.days);
}

async function toView(id: string, name: string, days: RoutineDay[]): Promise<RoutineView> {
  const db = getDb();
  const ids = [...new Set(days.flatMap((d) => d.exercises.map((e) => e.exerciseId)))];
  const rows = ids.length
    ? await db.select({ id: exercises.id, name: exercises.name }).from(exercises).where(inArray(exercises.id, ids))
    : [];
  const names = new Map(rows.map((r) => [r.id, r.name]));
  return {
    id,
    name,
    days: days.map((d) => ({
      ...d,
      dayName: DAY_NAMES_ES[d.dayOfWeek] ?? "",
      exercises: d.exercises.map((e) => ({ ...e, exerciseName: names.get(e.exerciseId) ?? "Ejercicio eliminado" })),
    })),
  };
}

export async function getActiveRoutine(): Promise<RoutineView | null> {
  const row = await getActiveRoutineRow(getDb());
  return row ? toView(row.id, row.name, row.days) : null;
}

export interface TodayPlanItem {
  exerciseId: string;
  exerciseName: string;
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

/** Today's routine day with a recommendation per exercise, or null on rest days / no routine. */
export async function getTodayPlan(date: string = today()): Promise<TodayPlan | null> {
  const routine = await getActiveRoutine();
  if (!routine) return null;
  const day = routine.days.find((d) => d.dayOfWeek === isoDayOfWeek(date));
  if (!day) return null;
  const logged = new Set(await getExerciseIdsLoggedOn(getDb(), date));
  const items = await Promise.all(
    day.exercises.map(async (e) => ({
      exerciseId: e.exerciseId,
      exerciseName: e.exerciseName,
      sets: e.sets,
      repMin: e.repMin,
      repMax: e.repMax,
      doneToday: logged.has(e.exerciseId),
      recommendation: await getRecommendation(e.exerciseId, { sets: e.sets, repMin: e.repMin, repMax: e.repMax }),
    })),
  );
  return { routineName: routine.name, date, dayName: day.dayName, title: day.title, items };
}
