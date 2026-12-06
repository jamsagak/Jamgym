"use client";

import { logSessionExerciseAction } from "@/app/actions";
import type { UnlockedAchievement } from "@/server/gamification/service";
import { unsyncedEntries, type TrainingSession } from "./session";

export interface SyncResult {
  unlocked: UnlockedAchievement[];
  error: string | null;
}

/**
 * Saves every finished-but-unsaved exercise, one at a time and in order: the first
 * call creates the session's workout and the rest append to it. `get` must return the
 * latest session (it changes while requests are in flight); `update` applies a change.
 */
export async function syncSession(
  get: () => TrainingSession | null,
  update: (fn: (s: TrainingSession) => TrainingSession) => void,
): Promise<SyncResult> {
  const unlocked: UnlockedAchievement[] = [];
  for (let guard = 0; guard < 50; guard++) {
    const session = get();
    if (!session) break;
    const [entry] = unsyncedEntries(session);
    if (!entry) break;
    const result = await logSessionExerciseAction({
      workoutId: session.workoutId,
      title: session.title,
      ...(entry.cardio
        ? { cardio: { exerciseId: entry.item.exerciseId, ...entry.cardio } }
        : { strength: { exerciseId: entry.item.exerciseId, sets: entry.sets } }),
    });
    if (!result.ok) return { unlocked, error: result.error };
    unlocked.push(...result.data.unlocked);
    update((s) => ({
      ...s,
      workoutId: result.data.workoutId,
      progress: s.progress.map((p, i) =>
        i !== entry.index
          ? p
          : entry.cardio
            ? { ...p, cardioPersisted: true }
            : { ...p, persisted: p.persisted + entry.sets.length },
      ),
    }));
  }
  return { unlocked, error: null };
}
