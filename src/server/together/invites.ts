/**
 * Session invites ("Entrenar juntos"): a friend proposes a local date and time, the other
 * accepts or declines, either can cancel. Expiry is lazy (derived from `session_date`
 * when read; there is no scheduler). Writes follow the lock order in ./locks.ts, and the
 * acting user always comes from the session: invite ids are checked against them here.
 */
import { and, asc, eq, gte, inArray, lt, or, sql, type SQL } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { achievements, consistencyChallenges, trainingInvites, type TrainingInviteRow } from "@/db/schema";
import { addDays } from "@/domain/dates";
import { inviteState, validateInviteSchedule, type InviteState } from "@/domain/together";
import { nowTime, today } from "../clock";
import { isUniqueViolation, UserFacingError } from "../errors";
import { createRateLimiter } from "../rateLimit";
import { inviteAnswerSchema, trainingInviteSchema, type InviteAnswer } from "../schemas";
import { listFriendIds, lockPair, relationBetween } from "../social/access";
import { requireTarget } from "../social/friends";
import { createNotification, deleteEntityNotifications, deleteNotificationsBetween, markEntityNotificationsRead } from "../social/notifications";
import { lockActor } from "./locks";
import { getPublicPeople, type PublicPerson } from "./people";

/** Sends per user and minute (in memory; the DB caps below survive restarts). */
export const inviteRateLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 });
/** Pending invites sent for today or later. */
export const MAX_PENDING_INVITES_SENT = 10;
/** Invites created by one user in the last 24 hours. */
export const MAX_INVITES_PER_DAY = 20;
/** Pending/accepted invites between two people for today or later. */
export const MAX_LIVE_INVITES_PER_PAIR = 3;
/** Invites created by the actor to the same person in the last 24 hours (stops send → cancel → send loops). */
export const MAX_INVITES_PER_PAIR_PER_DAY = 3;

const UUID_RE = /^[0-9a-f-]{36}$/i;
const NOT_AVAILABLE = "Esa invitación ya no está disponible.";
const SAME_DAY = "Ya hay una sesión con esa persona ese día.";
const NOT_FOUND = "No encontré a esa persona.";

/** SQL condition: the invite is between `a` and `b`, in either direction. */
function pairCondition(a: string, b: string): SQL {
  return or(
    and(eq(trainingInvites.inviterId, a), eq(trainingInvites.inviteeId, b)),
    and(eq(trainingInvites.inviterId, b), eq(trainingInvites.inviteeId, a)),
  )!;
}

const LIVE = inArray(trainingInvites.status, ["pending", "accepted"]);

/** Invites `username` (a friend) to train together. Returns the new invite id. */
export async function sendTrainingInvite(actorId: string, username: string, raw: unknown): Promise<{ id: string }> {
  if (!inviteRateLimiter.hit(actorId)) throw new UserFacingError("Vas muy rápido. Espera un momento.");
  const input = trainingInviteSchema.parse(raw);
  const todayStr = today();
  const schedule = validateInviteSchedule({ date: input.date, time: input.time, today: todayStr, nowTime: nowTime() });
  if (!schedule.ok) {
    if (schedule.reason === "past") throw new UserFacingError("Esa hora ya pasó.");
    if (schedule.reason === "too_far") throw new UserFacingError("Solo puedes invitar con hasta 14 días de antelación.");
    throw new UserFacingError("Fecha u hora no válidas.");
  }
  const targetId = await requireTarget(actorId, username);

  try {
    return await getDb().transaction(async (tx) => {
      await lockActor(tx, actorId);
      await lockPair(tx, actorId, targetId);
      const relation = await relationBetween(actorId, targetId, tx);
      if (relation === "blocked_by") throw new UserFacingError(NOT_FOUND);
      if (relation !== "friends") throw new UserFacingError("Solo puedes invitar a tus amigos.");

      const mine = eq(trainingInvites.inviterId, actorId);
      const toTarget = and(mine, eq(trainingInvites.inviteeId, targetId));
      const pair = pairCondition(actorId, targetId);
      const lastDay = sql`${trainingInvites.createdAt} > now() - interval '24 hours'`;
      const upcoming = gte(trainingInvites.sessionDate, todayStr);
      const n = (condition: SQL | undefined) => sql<number>`(count(*) filter (where ${condition}))::int`;
      const [counts] = await tx
        .select({
          pendingSent: n(and(mine, eq(trainingInvites.status, "pending"), upcoming)),
          sentToday: n(and(mine, lastDay)),
          livePair: n(and(pair, LIVE, upcoming)),
          pairToday: n(and(toTarget, lastDay)),
          sameDate: n(and(pair, LIVE, eq(trainingInvites.sessionDate, input.date))),
          declinedSameDate: n(and(toTarget, eq(trainingInvites.status, "declined"), eq(trainingInvites.sessionDate, input.date))),
        })
        .from(trainingInvites)
        .where(or(eq(trainingInvites.inviterId, actorId), eq(trainingInvites.inviteeId, actorId)));
      if (!counts) throw new Error("Invite count returned no row");
      if (counts.pendingSent >= MAX_PENDING_INVITES_SENT) {
        throw new UserFacingError("Tienes demasiadas invitaciones pendientes. Espera a que respondan o cancela alguna.");
      }
      if (counts.sentToday >= MAX_INVITES_PER_DAY) throw new UserFacingError("Ya enviaste muchas invitaciones hoy. Inténtalo mañana.");
      if (counts.livePair >= MAX_LIVE_INVITES_PER_PAIR) {
        throw new UserFacingError("Ya tienes varias sesiones pendientes con esa persona.");
      }
      if (counts.pairToday >= MAX_INVITES_PER_PAIR_PER_DAY) {
        throw new UserFacingError("Ya invitaste varias veces a esa persona hoy. Inténtalo mañana.");
      }
      if (counts.sameDate > 0) throw new UserFacingError(SAME_DAY);
      if (counts.declinedSameDate > 0) throw new UserFacingError("Ya rechazó una invitación para ese día.");

      const [created] = await tx
        .insert(trainingInvites)
        .values({ inviterId: actorId, inviteeId: targetId, sessionDate: input.date, sessionTime: input.time, note: input.note ?? "" })
        .returning({ id: trainingInvites.id });
      if (!created) throw new Error("Invite insert returned no row");
      await createNotification(tx, { userId: targetId, type: "session_invite", actorUserId: actorId, entityId: created.id });
      return { id: created.id };
    });
  } catch (error) {
    // Backstop only (lockPair already serializes both sides): the unique (pair, date) index fired.
    if (isUniqueViolation(error)) throw new UserFacingError(SAME_DAY);
    throw error;
  }
}

/** Accepts or declines a pending invite the actor received. Both answers notify the inviter. */
export async function respondTrainingInvite(actorId: string, inviteId: string, answer: InviteAnswer): Promise<void> {
  const choice = inviteAnswerSchema.parse(answer);
  if (!UUID_RE.test(String(inviteId))) throw new UserFacingError(NOT_AVAILABLE);
  const db = getDb();
  const [found] = await db
    .select({ inviterId: trainingInvites.inviterId })
    .from(trainingInvites)
    .where(and(eq(trainingInvites.id, inviteId), eq(trainingInvites.inviteeId, actorId)))
    .limit(1);
  if (!found) throw new UserFacingError(NOT_AVAILABLE);

  await db.transaction(async (tx) => {
    await lockPair(tx, actorId, found.inviterId);
    if (choice === "accept") {
      const relation = await relationBetween(actorId, found.inviterId, tx);
      if (relation === "blocked_by") throw new UserFacingError(NOT_FOUND);
      if (relation !== "friends") throw new UserFacingError(NOT_AVAILABLE);
    }
    const updated = await tx
      .update(trainingInvites)
      .set({ status: choice === "accept" ? "accepted" : "declined", respondedAt: sql`now()` })
      .where(
        and(
          eq(trainingInvites.id, inviteId),
          eq(trainingInvites.inviteeId, actorId),
          eq(trainingInvites.status, "pending"),
          gte(trainingInvites.sessionDate, today()),
        ),
      )
      .returning({ id: trainingInvites.id });
    if (!updated.length) throw new UserFacingError(NOT_AVAILABLE);
    await createNotification(tx, {
      userId: found.inviterId,
      type: choice === "accept" ? "session_accepted" : "session_declined",
      actorUserId: actorId,
      entityId: inviteId,
    });
    await markEntityNotificationsRead(tx, actorId, "session_invite", inviteId);
  });
}

/**
 * Cancels a pending or accepted invite (either person). A pending one disappears from the
 * other person's notifications; an accepted one replaces "se apunta" with "canceló".
 */
export async function cancelTrainingInvite(actorId: string, inviteId: string): Promise<void> {
  if (!UUID_RE.test(String(inviteId))) throw new UserFacingError(NOT_AVAILABLE);
  const db = getDb();
  const party = or(eq(trainingInvites.inviterId, actorId), eq(trainingInvites.inviteeId, actorId));
  const [found] = await db
    .select({ inviterId: trainingInvites.inviterId, inviteeId: trainingInvites.inviteeId })
    .from(trainingInvites)
    .where(and(eq(trainingInvites.id, inviteId), party))
    .limit(1);
  if (!found) throw new UserFacingError(NOT_AVAILABLE);
  const otherId = found.inviterId === actorId ? found.inviteeId : found.inviterId;

  await db.transaction(async (tx) => {
    await lockPair(tx, actorId, otherId);
    // Every write to this pair's invites holds lockPair, so the status read here is current.
    const cancellable = and(eq(trainingInvites.id, inviteId), party, LIVE, gte(trainingInvites.sessionDate, today()));
    const [before] = await tx.select({ status: trainingInvites.status }).from(trainingInvites).where(cancellable).limit(1);
    if (!before) throw new UserFacingError(NOT_AVAILABLE);
    const updated = await tx
      .update(trainingInvites)
      .set({ status: "cancelled", cancelledById: actorId, respondedAt: sql`now()` })
      .where(cancellable)
      .returning({ id: trainingInvites.id });
    if (!updated.length) throw new UserFacingError(NOT_AVAILABLE);
    if (before.status === "pending") {
      await deleteEntityNotifications(tx, ["session_invite"], inviteId);
    } else {
      await deleteEntityNotifications(tx, ["session_accepted"], inviteId);
      await createNotification(tx, { userId: otherId, type: "session_cancelled", actorUserId: actorId, entityId: inviteId });
    }
  });
}

/** Notification types removed when a pair stops being friends. */
const TOGETHER_PAIR_NOTIFICATIONS = [
  "session_invite",
  "session_accepted",
  "session_cancelled",
  "session_declined",
  "challenge_invite",
  "challenge_accepted",
] as const;

/**
 * Cancels the pair's live invites (today or later) and pending/active challenges and
 * deletes their Together notifications. Runs inside removeFriend / blockUser after
 * lockPair. `actorId` is null for blocks, so the blocked person learns nothing.
 * Past sessions are kept as history; reads hide them while the pair is not friends.
 */
export async function cancelTogetherBetween(tx: DbExecutor, a: string, b: string, actorId: string | null): Promise<void> {
  await tx
    .update(trainingInvites)
    .set({ status: "cancelled", cancelledById: actorId, respondedAt: sql`now()` })
    .where(and(pairCondition(a, b), LIVE, gte(trainingInvites.sessionDate, today())));
  await tx
    .update(consistencyChallenges)
    .set({ status: "cancelled", cancelledById: actorId, endedAt: sql`now()` })
    .where(
      and(
        or(
          and(eq(consistencyChallenges.creatorId, a), eq(consistencyChallenges.opponentId, b)),
          and(eq(consistencyChallenges.creatorId, b), eq(consistencyChallenges.opponentId, a)),
        ),
        inArray(consistencyChallenges.status, ["pending", "active"]),
      ),
    );
  await deleteNotificationsBetween(tx, a, b, [...TOGETHER_PAIR_NOTIFICATIONS]);
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

export interface InviteView {
  id: string;
  person: PublicPerson;
  date: string;
  /** Local `HH:MM`. */
  time: string;
  note: string;
  state: InviteState;
  direction: "in" | "out";
  /** null: no duo yet; "awarded": the viewer got the duo bonus; "none": duo without XP (weekly cap or undone workout). */
  bonus: "awarded" | "none" | null;
}

export interface InviteLists {
  /** Pending invites waiting for the viewer's answer. */
  received: InviteView[];
  /** Accepted sessions from today on (until the duo is recorded). */
  upcoming: InviteView[];
  /** Pending invites the viewer sent, including the ones that expired in the last 7 days. */
  sent: InviteView[];
  /** Accepted sessions of the last 7 days that already happened or already became a duo. */
  recent: InviteView[];
}

/** Days of history shown in `recent` and of expired invites shown in `sent`. */
const RECENT_DAYS = 7;

/** The viewer's invites with friends (stale rows of former friends are never shown). */
export async function listTrainingInvites(userId: string): Promise<InviteLists> {
  const empty: InviteLists = { received: [], upcoming: [], sent: [], recent: [] };
  const db = getDb();
  const friendIds = await listFriendIds(userId, db);
  if (!friendIds.length) return empty;
  const todayStr = today();
  const since = addDays(todayStr, -RECENT_DAYS);

  const rows = await db
    .select()
    .from(trainingInvites)
    .where(
      and(
        or(
          and(eq(trainingInvites.inviterId, userId), inArray(trainingInvites.inviteeId, friendIds)),
          and(eq(trainingInvites.inviteeId, userId), inArray(trainingInvites.inviterId, friendIds)),
        ),
        LIVE,
        gte(trainingInvites.sessionDate, since),
      ),
    )
    .orderBy(asc(trainingInvites.sessionDate), asc(trainingInvites.sessionTime), asc(trainingInvites.createdAt));
  if (!rows.length) return empty;

  const partnerOf = (r: TrainingInviteRow) => (r.inviterId === userId ? r.inviteeId : r.inviterId);
  const duoDates = [...new Set(rows.filter((r) => r.duoAwardedAt).map((r) => r.sessionDate))];
  const [people, awarded] = await Promise.all([
    getPublicPeople(db, rows.map(partnerOf)),
    duoDates.length
      ? db
          .select({ code: achievements.code })
          .from(achievements)
          .where(and(eq(achievements.userId, userId), inArray(achievements.code, duoDates.map((d) => `duo:${d}`))))
      : Promise.resolve([]),
  ]);
  const awardedCodes = new Set(awarded.map((a) => a.code));

  const lists: InviteLists = { received: [], upcoming: [], sent: [], recent: [] };
  for (const r of rows) {
    const person = people.get(partnerOf(r));
    if (!person) continue;
    const view: InviteView = {
      id: r.id,
      person,
      date: r.sessionDate,
      time: r.sessionTime.slice(0, 5),
      note: r.note,
      state: inviteState(r, todayStr),
      direction: r.inviterId === userId ? "out" : "in",
      bonus: r.duoAwardedAt ? (awardedCodes.has(`duo:${r.sessionDate}`) ? "awarded" : "none") : null,
    };
    if (r.status === "accepted") {
      if (r.sessionDate < todayStr || r.duoAwardedAt) lists.recent.push(view);
      else lists.upcoming.push(view);
    } else if (view.direction === "in") {
      if (r.sessionDate >= todayStr) lists.received.push(view);
    } else {
      lists.sent.push(view);
    }
  }
  lists.recent.sort((x, y) => (x.date === y.date ? y.time.localeCompare(x.time) : y.date.localeCompare(x.date)));
  return lists;
}

export interface UpcomingTogether {
  person: PublicPerson;
  date: string;
  /** Local `HH:MM`. */
  time: string;
}

/** Accepted sessions with friends today and tomorrow, in date and time order (Hoy card). */
export async function getUpcomingTogether(userId: string): Promise<UpcomingTogether[]> {
  const db = getDb();
  const friendIds = await listFriendIds(userId, db);
  if (!friendIds.length) return [];
  const todayStr = today();
  const rows = await db
    .select({
      inviterId: trainingInvites.inviterId,
      inviteeId: trainingInvites.inviteeId,
      sessionDate: trainingInvites.sessionDate,
      sessionTime: trainingInvites.sessionTime,
    })
    .from(trainingInvites)
    .where(
      and(
        or(
          and(eq(trainingInvites.inviterId, userId), inArray(trainingInvites.inviteeId, friendIds)),
          and(eq(trainingInvites.inviteeId, userId), inArray(trainingInvites.inviterId, friendIds)),
        ),
        eq(trainingInvites.status, "accepted"),
        gte(trainingInvites.sessionDate, todayStr),
        lt(trainingInvites.sessionDate, addDays(todayStr, 2)),
      ),
    )
    .orderBy(asc(trainingInvites.sessionDate), asc(trainingInvites.sessionTime));
  const partnerOf = (r: (typeof rows)[number]) => (r.inviterId === userId ? r.inviteeId : r.inviterId);
  const people = await getPublicPeople(db, rows.map(partnerOf));
  return rows.flatMap((r) => {
    const person = people.get(partnerOf(r));
    return person ? [{ person, date: r.sessionDate, time: r.sessionTime.slice(0, 5) }] : [];
  });
}
