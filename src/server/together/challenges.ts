/**
 * Consistency challenges ("Entrenar juntos"): two friends each commit to hit their own
 * routine plan (a target of sessions per ISO week, snapshotted at creation / acceptance)
 * for 2 or 4 weeks starting the Monday after acceptance. Completion is individual: each
 * person who hits every week earns `challenge:<id>`; there is no winner or loser.
 *
 * There is no scheduler: finalizeChallenges runs lazily on every create, answer, cancel,
 * list and log, so ended challenges become `finished` and ignored invitations `expired`
 * before anything is counted or shown. Writes follow the lock order in ./locks.ts.
 *
 * Progress counts only on-time logs (made before the end of the next day), so a missed
 * week cannot be fixed by back-dating a workout.
 */
import { and, asc, desc, eq, gte, inArray, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { consistencyChallenges, type ChallengeStatus, type ConsistencyChallengeRow, type WorkoutRow } from "@/db/schema";
import { addDays } from "@/domain/dates";
import { decideProfileAccess } from "@/domain/privacy";
import {
  challengeAchievement,
  challengeProgress,
  LATE_LOG_GRACE_DAYS,
  nextMonday,
  PENDING_CHALLENGE_TTL_DAYS,
  type ChallengeProgress,
} from "@/domain/together";
import { today } from "../clock";
import { isUniqueViolation, UserFacingError } from "../errors";
import { awardAchievements, type UnlockedAchievement } from "../gamification/service";
import { createRateLimiter } from "../rateLimit";
import { getActiveRoutineRow } from "../routines/repository";
import { challengeSchema, inviteAnswerSchema, type InviteAnswer } from "../schemas";
import { listFriendIds, lockPair, relationBetween } from "../social/access";
import { requireTarget } from "../social/friends";
import { createNotification, deleteEntityNotifications, markEntityNotificationsRead } from "../social/notifications";
import { getPrivacySettingsMap } from "../social/privacy";
import { getTrainedDatesForUsers } from "../workouts/repository";
import { lockActor } from "./locks";
import { getPublicPeople, type PublicPerson } from "./people";

/** Challenges created per user and minute (in memory; the DB caps below survive restarts). */
export const challengeRateLimiter = createRateLimiter({ limit: 5, windowMs: 60_000 });
/** Pending/active challenges a user can create while being part of (either role). */
export const MAX_LIVE_CHALLENGES = 3;
/** Challenges created by one user in the last 24 hours. */
export const MAX_CHALLENGES_PER_DAY = 5;
/** Ended challenges listed after the live ones. */
const RECENT_ENDED = 10;

const UUID_RE = /^[0-9a-f-]{36}$/i;
const NOT_AVAILABLE = "Ese reto ya no está disponible.";
const NOT_FOUND = "No encontré a esa persona.";
const ALREADY_LIVE = "Ya tienen un reto en marcha.";

const c = consistencyChallenges;
const LIVE_STATUSES: ChallengeStatus[] = ["pending", "active"];
const LIVE = inArray(c.status, LIVE_STATUSES);

/** SQL condition: `userId` is the creator or the opponent. */
function partyOf(userId: string): SQL {
  return or(eq(c.creatorId, userId), eq(c.opponentId, userId))!;
}

/** SQL condition: the challenge is between `a` and `b`, in either direction. */
function pairCondition(a: string, b: string): SQL {
  return or(and(eq(c.creatorId, a), eq(c.opponentId, b)), and(eq(c.creatorId, b), eq(c.opponentId, a)))!;
}

/** Sessions per week a routine commits to (distinct scheduled weekdays), 0 without one. */
async function routineTarget(db: DbExecutor, userId: string): Promise<number> {
  const routine = await getActiveRoutineRow(db, userId);
  return routine ? new Set(routine.days.map((d) => d.dayOfWeek)).size : 0;
}

/**
 * Lazy state changes for the challenges of `userIds` (either role): active challenges whose
 * last week ended (`end_week + 6 < today`) become `finished`, and invitations nobody
 * answered within PENDING_CHALLENGE_TTL_DAYS become `expired`. Both set `ended_at`.
 * Idempotent and cheap (two indexed updates); safe inside or outside a transaction.
 */
export async function finalizeChallenges(db: DbExecutor, userIds: string[], todayStr: string = today()): Promise<void> {
  const ids = [...new Set(userIds)];
  if (!ids.length) return;
  const parties = or(inArray(c.creatorId, ids), inArray(c.opponentId, ids));
  await db
    .update(c)
    .set({ status: "finished", endedAt: sql`now()` })
    .where(and(parties, eq(c.status, "active"), lt(c.endWeek, addDays(todayStr, -6))));
  await db
    .update(c)
    .set({ status: "expired", endedAt: sql`now()` })
    .where(
      and(
        parties,
        eq(c.status, "pending"),
        sql`${c.createdAt} < now() - make_interval(days => ${PENDING_CHALLENGE_TTL_DAYS}::int)`,
      ),
    );
}

/** Challenges `username` (a friend) to keep their plans for `weeks` weeks. Returns the new id. */
export async function createChallenge(actorId: string, username: string, weeks: number): Promise<{ id: string }> {
  if (!challengeRateLimiter.hit(actorId)) throw new UserFacingError("Vas muy rápido. Espera un momento.");
  const input = challengeSchema.parse({ weeks });
  const targetId = await requireTarget(actorId, username);

  try {
    return await getDb().transaction(async (tx) => {
      await lockActor(tx, actorId);
      await lockPair(tx, actorId, targetId);
      const relation = await relationBetween(actorId, targetId, tx);
      if (relation === "blocked_by") throw new UserFacingError(NOT_FOUND);
      if (relation !== "friends") throw new UserFacingError("Solo puedes retar a tus amigos.");
      await finalizeChallenges(tx, [actorId, targetId]);

      const n = (condition: SQL | undefined) => sql<number>`(count(*) filter (where ${condition}))::int`;
      const [counts] = await tx
        .select({
          live: n(LIVE),
          createdToday: n(and(eq(c.creatorId, actorId), sql`${c.createdAt} > now() - interval '24 hours'`)),
          livePair: n(and(LIVE, pairCondition(actorId, targetId))),
        })
        .from(c)
        .where(partyOf(actorId));
      if (!counts) throw new Error("Challenge count returned no row");
      if (counts.live >= MAX_LIVE_CHALLENGES) {
        throw new UserFacingError("Ya tienes demasiados retos en marcha. Termina o cancela alguno.");
      }
      if (counts.createdToday >= MAX_CHALLENGES_PER_DAY) throw new UserFacingError("Ya creaste muchos retos hoy. Inténtalo mañana.");

      const target = await routineTarget(tx, actorId);
      if (target < 1) throw new UserFacingError("Necesitas una rutina activa para retar.");
      if (counts.livePair > 0) throw new UserFacingError(ALREADY_LIVE);

      const [created] = await tx
        .insert(c)
        .values({ creatorId: actorId, opponentId: targetId, weeks: input.weeks, creatorTarget: target })
        .returning({ id: c.id });
      if (!created) throw new Error("Challenge insert returned no row");
      await createNotification(tx, { userId: targetId, type: "challenge_invite", actorUserId: actorId, entityId: created.id });
      return { id: created.id };
    });
  } catch (error) {
    // Backstop only (lockPair already serializes both sides): the one-live-per-pair index fired.
    if (isUniqueViolation(error)) throw new UserFacingError(ALREADY_LIVE);
    throw error;
  }
}

/**
 * Accepts or declines a pending challenge the actor received. Accepting snapshots the
 * actor's routine target and starts it the next Monday. Declines notify nobody.
 */
export async function respondChallenge(actorId: string, challengeId: string, answer: InviteAnswer): Promise<void> {
  const choice = inviteAnswerSchema.parse(answer);
  if (!UUID_RE.test(String(challengeId))) throw new UserFacingError(NOT_AVAILABLE);
  const db = getDb();
  const [found] = await db
    .select({ creatorId: c.creatorId, weeks: c.weeks })
    .from(c)
    .where(and(eq(c.id, challengeId), eq(c.opponentId, actorId)))
    .limit(1);
  if (!found) throw new UserFacingError(NOT_AVAILABLE);

  await db.transaction(async (tx) => {
    await lockPair(tx, actorId, found.creatorId);
    await finalizeChallenges(tx, [actorId, found.creatorId]);
    let accepted: Partial<ConsistencyChallengeRow> = {};
    if (choice === "accept") {
      const relation = await relationBetween(actorId, found.creatorId, tx);
      if (relation === "blocked_by") throw new UserFacingError(NOT_FOUND);
      if (relation !== "friends") throw new UserFacingError(NOT_AVAILABLE);
      const target = await routineTarget(tx, actorId);
      if (target < 1) throw new UserFacingError("Necesitas una rutina activa para aceptar el reto.");
      const startWeek = nextMonday(today());
      accepted = { opponentTarget: target, startWeek, endWeek: addDays(startWeek, 7 * (found.weeks - 1)) };
    }
    const updated = await tx
      .update(c)
      .set({ ...accepted, status: choice === "accept" ? "active" : "declined", respondedAt: sql`now()` })
      .where(and(eq(c.id, challengeId), eq(c.opponentId, actorId), eq(c.status, "pending")))
      .returning({ id: c.id });
    if (!updated.length) throw new UserFacingError(NOT_AVAILABLE);
    if (choice === "accept") {
      await createNotification(tx, { userId: found.creatorId, type: "challenge_accepted", actorUserId: actorId, entityId: challengeId });
    }
    await markEntityNotificationsRead(tx, actorId, "challenge_invite", challengeId);
  });
}

/** Cancels a pending or active challenge (either person). Nobody is notified. */
export async function cancelChallenge(actorId: string, challengeId: string): Promise<void> {
  if (!UUID_RE.test(String(challengeId))) throw new UserFacingError(NOT_AVAILABLE);
  const db = getDb();
  const party = partyOf(actorId);
  const [found] = await db
    .select({ creatorId: c.creatorId, opponentId: c.opponentId })
    .from(c)
    .where(and(eq(c.id, challengeId), party))
    .limit(1);
  if (!found) throw new UserFacingError(NOT_AVAILABLE);
  const otherId = found.creatorId === actorId ? found.opponentId : found.creatorId;

  await db.transaction(async (tx) => {
    await lockPair(tx, actorId, otherId);
    // A challenge whose period already ended is finished, not cancelled.
    await finalizeChallenges(tx, [actorId, otherId]);
    // Every write to this pair's challenges holds lockPair, so the status read here is current.
    const cancellable = and(eq(c.id, challengeId), party, LIVE);
    const [before] = await tx.select({ status: c.status }).from(c).where(cancellable).limit(1);
    if (!before) throw new UserFacingError(NOT_AVAILABLE);
    const updated = await tx
      .update(c)
      .set({ status: "cancelled", cancelledById: actorId, endedAt: sql`now()` })
      .where(cancellable)
      .returning({ id: c.id });
    if (!updated.length) throw new UserFacingError(NOT_AVAILABLE);
    if (before.status === "pending") await deleteEntityNotifications(tx, ["challenge_invite"], challengeId);
  });
}

// ---------------------------------------------------------------------------
// Gamification hook
// ---------------------------------------------------------------------------

/**
 * Runs inside writeEntries after `userId` logged into `workout`: for each of the user's
 * active challenges that already started, checks the user's own progress (own snapshot
 * target, on-time logs only) and awards `challenge:<id>` once every week is hit.
 * Challenges finished within the late-log grace (LATE_LOG_GRACE_DAYS after their last
 * Sunday) are checked too, so the last Sunday logged on Monday still completes them.
 * Returns the newly unlocked achievements (linked to `workout`, so an undo revokes them).
 */
export async function evaluateChallenges(
  tx: DbExecutor,
  userId: string,
  workout: WorkoutRow,
  todayStr: string,
): Promise<UnlockedAchievement[]> {
  await finalizeChallenges(tx, [userId], todayStr);
  const active = await tx
    .select()
    .from(c)
    .where(
      and(
        partyOf(userId),
        inArray(c.status, ["active", "finished"]),
        lte(c.startWeek, workout.performedOn),
        // Last Sunday (end_week + 6) no older than the grace: active ones always pass.
        gte(c.endWeek, addDays(todayStr, -6 - LATE_LOG_GRACE_DAYS)),
      ),
    );
  const started = active.filter((r): r is ConsistencyChallengeRow & { startWeek: string; endWeek: string } => !!r.startWeek && !!r.endWeek);
  if (!started.length) return [];

  const from = started.reduce((min, r) => (r.startWeek < min ? r.startWeek : min), started[0]!.startWeek);
  const to = started.reduce((max, r) => (r.endWeek > max ? r.endWeek : max), started[0]!.endWeek);
  const dates = (await getTrainedDatesForUsers(tx, [userId], from, addDays(to, 6), { onTimeOnly: true })).get(userId) ?? [];

  const unlocked: UnlockedAchievement[] = [];
  for (const r of started) {
    const target = r.creatorId === userId ? r.creatorTarget : r.opponentTarget;
    if (!target) continue;
    const progress = challengeProgress({ startWeek: r.startWeek, weeks: r.weeks, target, trainedDates: dates, today: todayStr });
    if (progress.completed) unlocked.push(...(await awardAchievements(tx, userId, [challengeAchievement(r.id, r.weeks)], workout.id)));
  }
  return unlocked;
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

export type ChallengeState = "pending_in" | "pending_out" | "active" | "finished" | "cancelled" | "declined" | "expired";

export interface ChallengeView {
  id: string;
  person: PublicPerson;
  weeks: number;
  /** Monday of the first week; null until accepted. */
  startWeek: string | null;
  state: ChallengeState;
  /** The viewer's progress (active and finished challenges). */
  me: ChallengeProgress | null;
  /** The friend's progress, only when they share both workouts and routine ("Progreso privado" otherwise). */
  them: ChallengeProgress | null;
}

function stateOf(row: ConsistencyChallengeRow, userId: string): ChallengeState {
  if (row.status === "pending") return row.opponentId === userId ? "pending_in" : "pending_out";
  return row.status;
}

/**
 * The viewer's challenges with friends: every live one, then the last RECENT_ENDED ended
 * ones (stale rows of former friends are never shown). A challenge where both people have
 * already missed a week is finished early, when both share workouts and routine.
 */
export async function listChallenges(userId: string): Promise<ChallengeView[]> {
  const db = getDb();
  const friendIds = await listFriendIds(userId, db);
  if (!friendIds.length) return [];
  const todayStr = today();
  await finalizeChallenges(db, [userId], todayStr);

  const withFriends = or(
    and(eq(c.creatorId, userId), inArray(c.opponentId, friendIds)),
    and(eq(c.opponentId, userId), inArray(c.creatorId, friendIds)),
  );
  const [live, ended] = await Promise.all([
    db.select().from(c).where(and(withFriends, LIVE)).orderBy(desc(c.createdAt), asc(c.id)),
    db
      .select()
      .from(c)
      .where(and(withFriends, inArray(c.status, ["finished", "cancelled", "declined", "expired"])))
      .orderBy(desc(sql`coalesce(${c.endedAt}, ${c.respondedAt}, ${c.createdAt})`), asc(c.id))
      .limit(RECENT_ENDED),
  ]);
  const rows = [...live, ...ended];
  if (!rows.length) return [];

  const partnerOf = (r: ConsistencyChallengeRow) => (r.creatorId === userId ? r.opponentId : r.creatorId);
  const partnerIds = [...new Set(rows.map(partnerOf))];
  const withProgress = rows.filter(
    (r): r is ConsistencyChallengeRow & { startWeek: string; endWeek: string } =>
      (r.status === "active" || r.status === "finished") && !!r.startWeek && !!r.endWeek,
  );
  const from = withProgress.reduce<string | null>((min, r) => (min === null || r.startWeek < min ? r.startWeek : min), null);
  const to = withProgress.reduce<string | null>((max, r) => (max === null || r.endWeek > max ? r.endWeek : max), null);
  const [people, settings, trained] = await Promise.all([
    getPublicPeople(db, partnerIds),
    getPrivacySettingsMap([userId, ...partnerIds], db),
    from && to
      ? getTrainedDatesForUsers(db, [userId, ...withProgress.map(partnerOf)], from, addDays(to, 6), { onTimeOnly: true })
      : Promise.resolve(new Map<string, string[]>()),
  ]);

  const views: ChallengeView[] = [];
  for (const r of rows) {
    const partnerId = partnerOf(r);
    const person = people.get(partnerId);
    if (!person) continue;
    let state = stateOf(r, userId);
    let me: ChallengeProgress | null = null;
    let them: ChallengeProgress | null = null;
    if ((r.status === "active" || r.status === "finished") && r.startWeek) {
      const iCreated = r.creatorId === userId;
      const progressOf = (id: string, target: number | null) =>
        target ? challengeProgress({ startWeek: r.startWeek!, weeks: r.weeks, target, trainedDates: trained.get(id) ?? [], today: todayStr }) : null;
      me = progressOf(userId, iCreated ? r.creatorTarget : r.opponentTarget);
      const theirs = progressOf(partnerId, iCreated ? r.opponentTarget : r.creatorTarget);
      // The target reveals planned days, so a side is visible only with both workouts and routine.
      const visible = (settingsOf: string) => {
        const access = decideProfileAccess("friends", settings.get(settingsOf)!);
        return access.workouts && access.routine;
      };
      const theirsVisible = visible(partnerId);
      // Both already missed a week: nothing left to play for, so it ends now. Only when each
      // side's outcome is visible to the other: the early end itself reveals both misses.
      if (r.status === "active" && me?.failed && theirs?.failed && theirsVisible && visible(userId)) {
        await db
          .update(c)
          .set({ status: "finished", endedAt: sql`now()` })
          .where(and(eq(c.id, r.id), eq(c.status, "active")));
        state = "finished";
      }
      them = theirsVisible ? theirs : null;
    }
    views.push({ id: r.id, person, weeks: r.weeks, startWeek: r.startWeek, state, me, them });
  }
  return views;
}
