/**
 * "Copiar rutina": copies a friend's active routine (when they share it) into the
 * viewer's account. Global exercises keep their id; the friend's custom exercises are
 * duplicated as the viewer's own (with their guide), or mapped to the viewer's exercise
 * with the same name. No weights are copied: routines only hold sets and rep ranges,
 * and the progression engine works from the viewer's own history. The new routine
 * starts a new mesocycle (its anchor derives from its creation date, as createRoutine).
 */
import { and, asc, eq, inArray, isNotNull, or } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { exercises, routines, users, type ExerciseRow, type RoutineDay } from "@/db/schema";
import { hiddenFromViewer, sharesActivity } from "@/domain/privacy";
import { UserFacingError } from "../errors";
import { exerciseVisibleTo } from "../exercises/visibility";
import { deactivation, getActiveRoutineRow } from "../routines/repository";
import { createRoutineSchema } from "../schemas";
import { getViewerAccess } from "./access";
import { createNotification } from "./notifications";
import { getPrivacySettings } from "./privacy";
import { findUserIdByUsername } from "./usernames";

export type CopyRoutineMode = "replace" | "inactive";

export interface CopyRoutineResult {
  routineId: string;
  name: string;
  active: boolean;
  /** Custom exercises created in the viewer's library. */
  exercisesCreated: number;
}

/** The viewer's own (or global) exercise for a friend's custom one: same slug, or a fresh copy. */
async function mapCustomExercise(tx: DbExecutor, viewerId: string, source: ExerciseRow): Promise<{ id: string; created: boolean }> {
  const [existing] = await tx
    .select()
    .from(exercises)
    // A library exercise an admin archived is not offered again: the viewer gets their own copy.
    .where(and(eq(exercises.slug, source.slug), exerciseVisibleTo(viewerId), or(eq(exercises.archived, false), isNotNull(exercises.ownerUserId))))
    .orderBy(asc(exercises.ownerUserId))
    .limit(1);
  if (existing) {
    if (existing.archived && existing.ownerUserId === viewerId) {
      await tx.update(exercises).set({ archived: false }).where(eq(exercises.id, existing.id));
    }
    return { id: existing.id, created: false };
  }
  const [created] = await tx
    .insert(exercises)
    .values({
      ownerUserId: viewerId,
      name: source.name,
      slug: source.slug,
      type: source.type,
      muscleGroup: source.muscleGroup,
      equipment: source.equipment,
      repMin: source.repMin,
      repMax: source.repMax,
      targetSets: source.targetSets,
      incrementKg: source.incrementKg,
      cardioType: source.cardioType,
      // The owner's notes are private (shown only on their exercise page): never copied.
      notes: "",
      createdBy: "manual",
      guideRef: source.guideRef,
      guideImages: source.guideImages,
      instructions: source.instructions,
      tips: source.tips,
      commonMistakes: source.commonMistakes,
    })
    .returning({ id: exercises.id });
  if (!created) throw new Error("Exercise copy returned no row");
  return { id: created.id, created: true };
}

export async function copyFriendRoutine(viewerId: string, username: string, rawMode: CopyRoutineMode): Promise<CopyRoutineResult> {
  const mode: CopyRoutineMode = rawMode === "inactive" ? "inactive" : "replace";
  const db = getDb();
  const ownerId = await findUserIdByUsername(username, db);
  if (!ownerId) throw new UserFacingError("No encontré a esa persona.");
  if (ownerId === viewerId) throw new UserFacingError("Esa ya es tu rutina.");
  const { relation, access, settings } = await getViewerAccess(viewerId, ownerId, db);
  // Someone who blocked the viewer, or a stranger hidden from search, does not exist for them.
  if (!access.found || hiddenFromViewer(relation, settings)) throw new UserFacingError("No encontré a esa persona.");
  if (relation !== "friends" || !access.routine) throw new UserFacingError("No puedes ver la rutina de esta persona.");
  const source = await getActiveRoutineRow(db, ownerId);
  if (!source || !source.days.length) throw new UserFacingError("Esta persona no tiene una rutina activa.");

  const [owner] = await db.select({ username: users.username }).from(users).where(eq(users.id, ownerId)).limit(1);
  const suffix = ` · de @${owner?.username ?? username}`;
  const name = `${source.name.slice(0, Math.max(2, 80 - suffix.length))}${suffix}`.slice(0, 80);

  const result = await db.transaction(async (tx) => {
    const ids = [...new Set(source.days.flatMap((d) => d.exercises.map((e) => e.exerciseId)))];
    const rows = ids.length ? await tx.select().from(exercises).where(inArray(exercises.id, ids)) : [];
    const mapping = new Map<string, string>();
    let exercisesCreated = 0;
    for (const row of rows) {
      if (row.ownerUserId === null) mapping.set(row.id, row.id);
      else if (row.ownerUserId === ownerId) {
        const mapped = await mapCustomExercise(tx, viewerId, row);
        mapping.set(row.id, mapped.id);
        if (mapped.created) exercisesCreated += 1;
      }
      // Anything else (an exercise the owner cannot see) is dropped from the copy.
    }

    const days: RoutineDay[] = source.days
      .map((d) => {
        const seen = new Set<string>();
        const list = d.exercises.flatMap((e) => {
          const id = mapping.get(e.exerciseId);
          if (!id || seen.has(id)) return [];
          seen.add(id);
          return [{ exerciseId: id, sets: e.sets, repMin: e.repMin, repMax: e.repMax }];
        });
        return { dayOfWeek: d.dayOfWeek, title: d.title, exercises: list };
      })
      .filter((d) => d.exercises.length > 0);
    const input = createRoutineSchema.parse({ name, activate: mode === "replace", days });
    const sorted = [...input.days].sort((a, b) => a.dayOfWeek - b.dayOfWeek);

    if (input.activate) {
      await tx
        .update(routines)
        .set(deactivation())
        .where(and(eq(routines.userId, viewerId), eq(routines.active, true)));
    }
    const [routine] = await tx
      .insert(routines)
      .values({ userId: viewerId, name: input.name, active: input.activate, days: sorted, copiedFromUserId: ownerId })
      .returning({ id: routines.id, name: routines.name, active: routines.active });
    if (!routine) throw new Error("Routine insert returned no row");

    // Tell the friend, unless the copier keeps their activity private.
    if (sharesActivity(await getPrivacySettings(viewerId, tx))) {
      await createNotification(tx, { userId: ownerId, type: "routine_copied", actorUserId: viewerId, entityId: null });
    }
    return { routineId: routine.id, name: routine.name, active: routine.active, exercisesCreated };
  });
  return result;
}
