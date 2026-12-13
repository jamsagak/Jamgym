/**
 * Duo bonus ("Entreno en dúo"): when both people of an accepted session log a workout on
 * its date, each one earns `duo:<date>` (plus a `duos:<n>` milestone). Runs inside
 * writeEntries, in the logging transaction, so XP stays on the single award path.
 *
 * Guarantees:
 * - One duo bonus per user and date (`duo:<date>` + the unique (user_id, code) index), so
 *   re-logs, guided mode's per-exercise calls and a second session that day award nothing.
 * - At most DUO_WEEKLY_CAP per ISO week. The cap is soft under concurrency: two logs with
 *   different partners lock different pairs and can each see the other's award missing
 *   (at most one extra bonus).
 * - Only logs made after the invite was accepted count, for both people. Accepting after
 *   both already trained awards nothing (by design; the accept UI says so).
 * - Achievements link to each participant's own workout, so undoing it revokes them and a
 *   re-log awards the same code again. `duo_awarded_at` is never cleared. The partner's
 *   awards carry the time of their first qualifying log (not this transaction's), so the
 *   partner undoing a later log of that workout keeps them while that log remains.
 * - Concurrent logs by both people serialize on lockPair; the second sees the first's
 *   committed logs.
 * - Known rare race: if B has sessions with A and C on the same date and all three log at
 *   the same instant, two transactions can wait on each other (lockPair vs. the unique
 *   `duo:<date>` insert for B). Postgres aborts one with a deadlock error; retrying the log
 *   succeeds.
 */
import { and, asc, count, desc, eq, isNull, like, or, sql } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { achievements, trainingInvites, workouts, type WorkoutRow } from "@/db/schema";
import { addDays, isoWeekRange } from "@/domain/dates";
import { missionAchievements } from "@/domain/missions";
import { duoAchievements, LATE_LOG_GRACE_DAYS } from "@/domain/together";
import { awardAchievements, countDuosBetween, getWeeklyMissions, type UnlockedAchievement } from "../gamification/service";
import { lockPair, relationBetween } from "../social/access";
import { createNotification } from "../social/notifications";
import { firstLogSince, hasLogSince } from "../workouts/repository";
import { pairLockKey } from "./locks";

/**
 * Evaluates the accepted sessions of `workout.performedOn` after `userId` logged into
 * `workout`. Awards both participants and returns only the actor's new achievements.
 * Back-dated logs (older than LATE_LOG_GRACE_DAYS) are not evaluated.
 */
export async function evaluateDuoSessions(
  tx: DbExecutor,
  userId: string,
  workout: WorkoutRow,
  todayStr: string,
): Promise<UnlockedAchievement[]> {
  const date = workout.performedOn;
  if (date < addDays(todayStr, -LATE_LOG_GRACE_DAYS)) return [];

  const party = or(eq(trainingInvites.inviterId, userId), eq(trainingInvites.inviteeId, userId));
  const sessions = await tx
    .select({ id: trainingInvites.id, inviterId: trainingInvites.inviterId, inviteeId: trainingInvites.inviteeId })
    .from(trainingInvites)
    .where(and(party, eq(trainingInvites.status, "accepted"), eq(trainingInvites.sessionDate, date)));
  if (!sessions.length) return [];

  const withPartner = sessions.map((s) => {
    const partnerId = s.inviterId === userId ? s.inviteeId : s.inviterId;
    return { id: s.id, partnerId, key: pairLockKey(userId, partnerId) };
  });
  // Several pairs in one transaction are locked in ascending key order (locks.ts).
  withPartner.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  const unlocked: UnlockedAchievement[] = [];
  for (const { id, partnerId } of withPartner) {
    await lockPair(tx, userId, partnerId);
    const [invite] = await tx
      .select({ respondedAt: trainingInvites.respondedAt })
      .from(trainingInvites)
      .where(and(eq(trainingInvites.id, id), party, eq(trainingInvites.status, "accepted")))
      .limit(1);
    if (!invite?.respondedAt) continue;
    if ((await relationBetween(userId, partnerId, tx)) !== "friends") continue;

    const acceptedAt = invite.respondedAt;
    if (!(await hasLogSince(tx, workout.id, acceptedAt))) continue;
    const partnerLog = await latestQualifyingWorkout(tx, partnerId, date, acceptedAt);
    if (!partnerLog) continue;

    // The actor's awards use this transaction's time (its own log); the partner's use their log's.
    const participants = [
      { id: userId, workoutId: workout.id, unlockedAt: undefined },
      { id: partnerId, workoutId: partnerLog.workoutId, unlockedAt: partnerLog.firstLogAt },
    ];
    for (const p of participants) {
      const awarded = await awardDuo(tx, p.id, date, p.workoutId, p.unlockedAt);
      if (p.id === userId) unlocked.push(...awarded);
    }

    const [marked] = await tx
      .update(trainingInvites)
      .set({ duoAwardedAt: sql`now()` })
      .where(and(eq(trainingInvites.id, id), eq(trainingInvites.status, "accepted"), isNull(trainingInvites.duoAwardedAt)))
      .returning({ id: trainingInvites.id });
    // The actor sees the toast; the partner learns it from a notification (no bonus claim).
    if (marked) await createNotification(tx, { userId: partnerId, type: "duo_completed", actorUserId: userId, entityId: id });

    // The session week's missions, for both (a Sunday session logged on Monday included).
    for (const p of participants) {
      const { weekKey, missions } = await getWeeklyMissions(p.id, date, tx);
      const together = missions.filter((m) => m.id === "train_together");
      const awarded = await awardAchievements(tx, p.id, missionAchievements(weekKey, together, date), p.workoutId, p.unlockedAt);
      if (p.id === userId) unlocked.push(...awarded);
    }
  }
  return unlocked;
}

/**
 * The partner's latest workout on `date` with a log made after `since`, and the time of its
 * first such log. Locked FOR KEY SHARE so an undo running at the same time cannot delete it
 * under the achievement inserted here.
 */
async function latestQualifyingWorkout(
  tx: DbExecutor,
  partnerId: string,
  date: string,
  since: Date,
): Promise<{ workoutId: string; firstLogAt: string } | null> {
  const candidates = await tx
    .select({ id: workouts.id })
    .from(workouts)
    .where(and(eq(workouts.userId, partnerId), eq(workouts.performedOn, date)))
    .orderBy(desc(workouts.createdAt), asc(workouts.id))
    .for("key share");
  for (const c of candidates) {
    const firstLogAt = await firstLogSince(tx, c.id, since);
    if (firstLogAt) return { workoutId: c.id, firstLogAt };
  }
  return null;
}

/** Awards `duo:<date>` (and a milestone) to `userId` unless they already have it. */
async function awardDuo(
  tx: DbExecutor,
  userId: string,
  date: string,
  workoutId: string,
  unlockedAt: string | undefined,
): Promise<UnlockedAchievement[]> {
  const code = `duo:${date}`;
  const [existing] = await tx
    .select({ code: achievements.code })
    .from(achievements)
    .where(and(eq(achievements.userId, userId), eq(achievements.code, code)))
    .limit(1);
  if (existing) return [];
  const week = isoWeekRange(date);
  const weekDuoCount = await countDuosBetween(tx, userId, week.start, week.end);
  const lifetimeDuoCount = await countDuos(tx, userId);
  return awardAchievements(tx, userId, duoAchievements({ date, weekDuoCount, lifetimeDuoCount }), workoutId, unlockedAt);
}

/** Every `duo:<date>` of the user (`duos:<n>` milestones do not match `duo:%`). */
async function countDuos(tx: DbExecutor, userId: string): Promise<number> {
  const [row] = await tx
    .select({ n: count() })
    .from(achievements)
    .where(and(eq(achievements.userId, userId), like(achievements.code, "duo:%")));
  return row?.n ?? 0;
}
