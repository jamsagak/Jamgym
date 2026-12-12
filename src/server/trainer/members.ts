/**
 * What a trainer sees of a member (/entrenador/socios/<tntMemberId>). Members sign a
 * physical TNT contract and trainers are TNT staff: when the member linked the app,
 * the trainer sees the FULL training profile, with no consent prompt — but only after
 * assertMemberScope (TNT re-checks the scope on every open) and with an audit row for every view.
 *
 * Never returned: the coach chat, the coach's notes, watch metrics other than weight,
 * membership data (code/QR beyond the member code TNT gave the trainer).
 */
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "@/db/client";
import { athleteProfile, pendingTrainerRoutines, routines, tntMemberLinks, trainerMembers, type RoutineStatus } from "@/db/schema";
import { goalsOf } from "@/domain/goals";
import type { MesocyclePhase } from "@/domain/periodization";
import { today } from "../clock";
import { getTrainingStreak } from "../gamification/service";
import { getActiveRoutine, getCycleStatus, type RoutineView } from "../routines/service";
import { recentWorkouts, topPrs, weightTrend, type FriendWorkoutSummary } from "../social/profile";
import type { TrainerContext } from "./profiles";
import { assertMemberScope, writeTrainerAudit, type AuditMeta, type MemberScope } from "./scope";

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
  status: RoutineStatus | "pending_link";
  createdAt: Date;
  respondedAt: Date | null;
}

export interface TrainerMemberView {
  member: MemberScope;
  /** Null until the member links the app. */
  training: {
    profile: TrainerMemberProfile;
    routine: RoutineView | null;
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

  const sentPending = await db
    .select({ id: pendingTrainerRoutines.id, name: pendingTrainerRoutines.name, createdAt: pendingTrainerRoutines.createdAt })
    .from(pendingTrainerRoutines)
    .where(
      and(
        eq(pendingTrainerRoutines.tntMemberId, member.tntMemberId),
        eq(pendingTrainerRoutines.trainerUserId, trainer.userId),
        isNull(pendingTrainerRoutines.deliveredAt),
      ),
    )
    .orderBy(desc(pendingTrainerRoutines.createdAt));
  const pendingItems: TrainerRoutineStatusItem[] = sentPending.map((p) => ({ ...p, status: "pending_link", respondedAt: null }));

  const userId = member.memberUserId;
  if (!userId) return { member, training: null, sent: pendingItems };

  const date = today(now);
  const [[profileRow], routine, workouts, prs, streak, cycle, trend, sentRoutines] = await Promise.all([
    db.select().from(athleteProfile).where(eq(athleteProfile.userId, userId)).limit(1),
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

  const currentYear = Number(date.slice(0, 4));
  const profile: TrainerMemberProfile = {
    name: profileRow?.name || member.displayName,
    age: profileRow?.birthYear ? currentYear - profileRow.birthYear : null,
    sex: profileRow?.sex ?? null,
    heightCm: profileRow?.heightCm ?? null,
    weightKg: profileRow?.bodyweightKg ?? null,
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
    training: { profile, routine, workouts, prs, streak, phase: cycle?.current ?? null },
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
    .select({ tntMemberId: tntMemberLinks.tntMemberId })
    .from(tntMemberLinks)
    .where(and(inArray(tntMemberLinks.tntMemberId, rows.map((r) => r.tntMemberId)), isNull(tntMemberLinks.revokedAt)));
  const linkedIds = new Set(linked.map((l) => l.tntMemberId));
  return rows.map((r) => ({
    tntMemberId: r.tntMemberId,
    memberCode: r.memberCode,
    displayName: r.displayName,
    homeGymName: r.homeGymName,
    accessGymNames: r.accessGymNames,
    linked: linkedIds.has(r.tntMemberId),
    verifiedAt: r.verifiedAt,
  }));
}
