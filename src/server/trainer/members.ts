/**
 * What a trainer sees of a member (/entrenador/socios/<tntMemberId>). Members sign a
 * physical TNT contract and trainers are TNT staff: when the member linked the app,
 * the trainer sees the FULL training profile, with no consent prompt — but only after
 * assertMemberScope (TNT re-checks the scope on every open) and with an audit row for every view.
 *
 * Never returned: the coach chat, the coach's notes, watch metrics other than weight,
 * membership data (code/QR beyond the member code TNT gave the trainer), and never the
 * member's TNT photo. The picture shown is the member's app avatar (what friends see).
 */
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "@/db/client";
import { athleteProfile, exercises, pendingTrainerRoutines, routines, tntMemberLinks, trainerMembers, users, type RoutineStatus } from "@/db/schema";
import { GUIDE_IMAGE_PATH_RE } from "@/domain/exerciseGuide";
import { goalsOf } from "@/domain/goals";
import { currentBodyweightKg } from "@/domain/health";
import type { MesocyclePhase } from "@/domain/periodization";
import { getLatestWeightLog } from "../body/repository";
import { today } from "../clock";
import { getTrainingStreak } from "../gamification/service";
import { getActiveRoutine, getCycleStatus, type RoutineView } from "../routines/service";
import { recentWorkouts, topPrs, weightTrend, type FriendWorkoutSummary } from "../social/profile";
import { expirePendingRoutines } from "./assignments";
import type { TrainerContext } from "./profiles";
import { assertMemberScope, writeTrainerAudit, type AuditMeta, type MemberScope } from "./scope";
import { customAvatarColumns, personImage } from "../users/avatars";

export interface TrainerMemberProfile {
  name: string;
  age: number | null;
  sex: string | null;
  heightCm: number | null;
  weightKg: number | null;
  weightTrend: { points: { date: string; weightKg: number }[]; changeKg: number | null };
  bodyFatPct: number | null;
  experience: string;
  activityLevel: string | null;
  goals: string[];
  focusAreas: string[];
  equipment: string[];
  equipmentAccess: string | null;
  trainingDays: number[];
  sessionMinutes: number | null;
  injuries: string | null;
}

export interface TrainerRoutineStatusItem {
  id: string;
  name: string;
  /** `pending_link`: waiting for the member to link; `expired`: it waited too long and will not be delivered. */
  status: RoutineStatus | "pending_link" | "expired";
  createdAt: Date;
  respondedAt: Date | null;
}

export interface TrainerMemberView {
  member: MemberScope;
  /** The member's app avatar once they linked the app (custom → Google), else null. */
  image: string | null;
  /** Null until the member links the app. */
  training: {
    profile: TrainerMemberProfile;
    routine: RoutineView | null;
    /** Thumbnail (first guide image, or null) and cardio flag of every exercise in `routine`, by id. */
    routineMedia: Record<string, { thumbnail: string | null; cardio: boolean }>;
    workouts: FriendWorkoutSummary[];
    prs: { exerciseName: string; weightKg: number }[];
    streak: number;
    phase: MesocyclePhase | null;
  } | null;
  /** Routines this trainer prepared for the member, newest first. */
  sent: TrainerRoutineStatusItem[];
}

export async function getTrainerMemberView(trainer: TrainerContext, tntMemberId: string, meta: AuditMeta, now: Date = new Date()): Promise<TrainerMemberView> {
  const db = getDb();
  const member = await assertMemberScope(trainer, tntMemberId, now, db, meta);
  await writeTrainerAudit(db, trainer, { tntMemberId: member.tntMemberId, memberUserId: member.memberUserId, action: "view" }, meta);

  await expirePendingRoutines(db, member.tntMemberId, now);
  const sentPending = await db
    .select({
      id: pendingTrainerRoutines.id,
      name: pendingTrainerRoutines.name,
      createdAt: pendingTrainerRoutines.createdAt,
      expiredAt: pendingTrainerRoutines.expiredAt,
    })
    .from(pendingTrainerRoutines)
    .where(
      and(
        eq(pendingTrainerRoutines.tntMemberId, member.tntMemberId),
        eq(pendingTrainerRoutines.trainerUserId, trainer.userId),
        isNull(pendingTrainerRoutines.deliveredAt),
      ),
    )
    .orderBy(desc(pendingTrainerRoutines.createdAt));
  const pendingItems: TrainerRoutineStatusItem[] = sentPending.map(({ expiredAt, ...p }) => ({
    ...p,
    status: expiredAt ? "expired" : "pending_link",
    respondedAt: expiredAt,
  }));

  const userId = member.memberUserId;
  if (!userId) return { member, image: null, training: null, sent: pendingItems };

  const date = today(now);
  const [[person], [profileRow], latestWeighIn, routine, workouts, prs, streak, cycle, trend, sentRoutines] = await Promise.all([
    db.select({ image: users.image, ...customAvatarColumns }).from(users).where(eq(users.id, userId)).limit(1),
    db.select().from(athleteProfile).where(eq(athleteProfile.userId, userId)).limit(1),
    getLatestWeightLog(db, userId),
    getActiveRoutine(userId),
    recentWorkouts(db, userId, 8),
    topPrs(db, userId),
    getTrainingStreak(userId, date, db),
    getCycleStatus(userId, date),
    weightTrend(db, userId),
    db
      .select({ id: routines.id, name: routines.name, status: routines.status, createdAt: routines.createdAt, respondedAt: routines.respondedAt })
      .from(routines)
      .where(and(eq(routines.userId, userId), eq(routines.assignedByUserId, trainer.userId), eq(routines.source, "trainer")))
      .orderBy(desc(routines.createdAt))
      .limit(20),
  ]);

  const routineIds = [...new Set(routine?.days.flatMap((d) => d.exercises.map((e) => e.exerciseId)) ?? [])];
  const mediaRows = routineIds.length
    ? await db.select({ id: exercises.id, type: exercises.type, guideImages: exercises.guideImages }).from(exercises).where(inArray(exercises.id, routineIds))
    : [];
  const routineMedia = Object.fromEntries(
    mediaRows.map((r) => [r.id, { thumbnail: r.guideImages?.find((path) => GUIDE_IMAGE_PATH_RE.test(path)) ?? null, cardio: r.type === "cardio" }]),
  );

  const currentYear = Number(date.slice(0, 4));
  const profile: TrainerMemberProfile = {
    name: profileRow?.name || member.displayName,
    age: profileRow?.birthYear ? currentYear - profileRow.birthYear : null,
    sex: profileRow?.sex ?? null,
    heightCm: profileRow?.heightCm ?? null,
    weightKg: currentBodyweightKg(latestWeighIn?.weightKg ?? null, profileRow?.bodyweightKg ?? null),
    weightTrend: trend,
    bodyFatPct: profileRow?.bodyFatPct ?? null,
    experience: profileRow?.experience ?? "beginner",
    activityLevel: profileRow?.activityLevel ?? null,
    goals: profileRow ? goalsOf(profileRow) : [],
    focusAreas: profileRow?.focusAreas ?? [],
    equipment: profileRow?.equipment ?? [],
    equipmentAccess: profileRow?.equipmentAccess ?? null,
    trainingDays: profileRow?.trainingDays ?? [],
    sessionMinutes: profileRow?.sessionMinutes ?? null,
    injuries: profileRow?.injuries ?? null,
  };

  return {
    member,
    image: person ? personImage(person) : null,
    training: { profile, routine, routineMedia, workouts, prs, streak, phase: cycle?.current ?? null },
    sent: [...pendingItems, ...sentRoutines].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
  };
}

export interface TrainerMemberListItem {
  tntMemberId: string;
  memberCode: string;
  displayName: string;
  homeGymName: string | null;
  /** Sedes the member's plan may enter, as TNT last reported them. */
  accessGymNames: string[];
  linked: boolean;
  /** The linked member's app avatar (custom → Google), else null. */
  image: string | null;
  verifiedAt: Date;
}

/** Members this trainer looked up recently (their "Socios" list). */
export async function listTrainerMembers(trainer: TrainerContext, limit = 30): Promise<TrainerMemberListItem[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(trainerMembers)
    .where(eq(trainerMembers.trainerUserId, trainer.userId))
    .orderBy(desc(trainerMembers.verifiedAt))
    .limit(limit);
  if (!rows.length) return [];
  const linked = await db
    .select({ tntMemberId: tntMemberLinks.tntMemberId, image: users.image, ...customAvatarColumns })
    .from(tntMemberLinks)
    .innerJoin(users, eq(users.id, tntMemberLinks.userId))
    .where(and(inArray(tntMemberLinks.tntMemberId, rows.map((r) => r.tntMemberId)), isNull(tntMemberLinks.revokedAt)));
  const linkedImages = new Map(linked.map((l) => [l.tntMemberId, personImage(l)]));
  return rows.map((r) => ({
    tntMemberId: r.tntMemberId,
    memberCode: r.memberCode,
    displayName: r.displayName,
    homeGymName: r.homeGymName,
    accessGymNames: r.accessGymNames,
    linked: linkedImages.has(r.tntMemberId),
    image: linkedImages.get(r.tntMemberId) ?? null,
    verifiedAt: r.verifiedAt,
  }));
}
