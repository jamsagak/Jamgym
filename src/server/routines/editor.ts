/**
 * Read models for editing the routine: the exercise picker catalog (with list
 * thumbnails and each exercise's own defaults), the athlete's equipment and the day
 * being edited. Writes go through routines/service (saveRoutineDay).
 */
import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db/client";
import { exercises } from "@/db/schema";
import { equipmentItemsFromAccess, normalizeEquipment } from "@/domain/equipment";
import { exerciseThumbnail } from "@/domain/exerciseMedia";
import type { DayExercise } from "@/domain/routineEdit";
import type { EquipmentItem, ExerciseType, MuscleGroup } from "@/domain/types";
import { ensureProfileRow } from "../athlete/repository";
import { exerciseMediaColumns } from "../exercises/media";
import { exerciseVisibleTo } from "../exercises/visibility";
import { getActiveRoutine, getOwnRoutine, type RoutineView } from "./service";

export interface PickerExercise {
  id: string;
  name: string;
  type: ExerciseType;
  muscleGroup: MuscleGroup;
  equipment: string;
  /** Thumbnail URL (exerciseThumbnail: uploaded demo or guide illustration), or null. */
  thumbnail: string | null;
  repMin: number;
  repMax: number;
  targetSets: number;
}

export interface ExercisePickerData {
  catalog: PickerExercise[];
  /** Athlete's equipment; null when unknown (nothing is filtered out). */
  equipment: EquipmentItem[] | null;
}

/** Every non-archived exercise for the replace/add picker, plus the athlete's equipment. */
export async function getExercisePickerData(userId: string): Promise<ExercisePickerData> {
  const db = getDb();
  const [rows, profile] = await Promise.all([
    db
      .select({
        id: exercises.id,
        name: exercises.name,
        type: exercises.type,
        muscleGroup: exercises.muscleGroup,
        equipment: exercises.equipment,
        ...exerciseMediaColumns,
        repMin: exercises.repMin,
        repMax: exercises.repMax,
        targetSets: exercises.targetSets,
      })
      .from(exercises)
      .where(and(eq(exercises.archived, false), exerciseVisibleTo(userId)))
      .orderBy(exercises.name),
    ensureProfileRow(db, userId),
  ]);
  const items = profile.equipment?.length
    ? normalizeEquipment(profile.equipment as EquipmentItem[])
    : equipmentItemsFromAccess(profile.equipmentAccess);
  return {
    catalog: rows.map(({ guideImages, mediaId, mediaKind, posterMediaId, ...row }) => ({
      ...row,
      thumbnail: exerciseThumbnail({ guideImages, mediaId, mediaKind, posterMediaId }),
    })),
    equipment: items.length ? items : null,
  };
}

/**
 * The shared library only (no one's custom exercises), for trainer templates and
 * routines for members: every member can use these exercises.
 */
export async function getLibraryPickerCatalog(): Promise<PickerExercise[]> {
  const rows = await getDb()
    .select({
      id: exercises.id,
      name: exercises.name,
      type: exercises.type,
      muscleGroup: exercises.muscleGroup,
      equipment: exercises.equipment,
      ...exerciseMediaColumns,
      repMin: exercises.repMin,
      repMax: exercises.repMax,
      targetSets: exercises.targetSets,
    })
    .from(exercises)
    .where(and(eq(exercises.archived, false), isNull(exercises.ownerUserId)))
    .orderBy(exercises.name);
  return rows.map(({ guideImages, mediaId, mediaKind, posterMediaId, ...row }) => ({
    ...row,
    thumbnail: exerciseThumbnail({ guideImages, mediaId, mediaKind, posterMediaId }),
  }));
}

export interface DayEditorData {
  routineId: string;
  routineName: string;
  dayOfWeek: number;
  dayName: string;
  title: string;
  exercises: DayExercise[];
  /** Names of the day's exercises (also archived ones, which the picker catalog leaves out). */
  names: Record<string, string>;
  picker: ExercisePickerData;
}

/** The active routine's day `dayOfWeek` ready for the editor, or null (no routine / rest day). */
export async function getDayEditorData(userId: string, dayOfWeek: number): Promise<DayEditorData | null> {
  const [routine, picker] = await Promise.all([getActiveRoutine(userId), getExercisePickerData(userId)]);
  return routine ? editorDataOf(routine, dayOfWeek, picker) : null;
}

/**
 * Day `dayOfWeek` of one of the person's own routines (by id: a saved routine) ready for the
 * editor, or null (not theirs, a trainer proposal, deleted, or a rest day).
 */
export async function getOwnRoutineDayEditorData(userId: string, routineId: string, dayOfWeek: number): Promise<DayEditorData | null> {
  const [routine, picker] = await Promise.all([getOwnRoutine(userId, routineId), getExercisePickerData(userId)]);
  return routine ? editorDataOf(routine, dayOfWeek, picker) : null;
}

function editorDataOf(routine: RoutineView, dayOfWeek: number, picker: ExercisePickerData): DayEditorData | null {
  const day = routine.days.find((d) => d.dayOfWeek === dayOfWeek);
  if (!day) return null;
  return {
    routineId: routine.id,
    routineName: routine.name,
    dayOfWeek,
    dayName: day.dayName,
    title: day.title,
    exercises: day.exercises.map(({ exerciseId, sets, repMin, repMax }) => ({ exerciseId, sets, repMin, repMax })),
    names: Object.fromEntries(day.exercises.map((e) => [e.exerciseId, e.exerciseName])),
    picker,
  };
}
