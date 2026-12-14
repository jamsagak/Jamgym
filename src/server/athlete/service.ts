import { and, eq } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { athleteProfile, type AthleteProfileRow } from "@/db/schema";
import { buildTrainingGuidelines, type TrainingGuidelines } from "@/domain/bodyMetrics";
import { DAY_NAMES_ES, isoDayOfWeek } from "@/domain/dates";
import { effortText, type MesocyclePhase } from "@/domain/periodization";
import { equipmentAccessFromItems, normalizeEquipment, normalizeFocusAreas } from "@/domain/equipment";
import { goalsOf, normalizeGoals, resolvePrimaryGoal } from "@/domain/goals";
import type { EquipmentAccess, EquipmentItem, FocusArea, Goal, Motivation } from "@/domain/types";
import type { Mission } from "@/domain/missions";
import { getAttendance } from "../attendance/service";
import { today } from "../clock";
import { UserFacingError } from "../errors";
import { getPlayerLevel, getSkills, getTrainingStreak, getWeeklyMissions, listRecentRecords } from "../gamification/service";
import { recordWeightChange, withCurrentBodyweight } from "../body/currentWeight";
import { getWatchSummary, type WatchSummaryForCoach } from "../body/metrics";
import { getActiveRoutine, getCycleStatus, type RoutineView } from "../routines/service";
import { updateProfileSchema, type UpdateProfileInput } from "../schemas";
import { listFriendIds } from "../social/access";
import { getLastSessionDigest, type WorkoutDigest } from "../training/service";
import { countWorkouts, getLastWorkoutDate } from "../workouts/repository";
import { ensureProfileRow } from "./repository";

/** The athlete's profile; `bodyweightKg` is the current body weight (latest weigh-in first). */
export async function getProfile(userId: string): Promise<AthleteProfileRow> {
  const db = getDb();
  return withCurrentBodyweight(db, await ensureProfileRow(db, userId));
}

const pick = <T>(value: T | undefined, current: T): T => (value === undefined ? current : value);

export const sortDays = (days: number[]): number[] => [...new Set(days)].sort((a, b) => a - b);

/**
 * Equipment fields after an update: a new `equipment` list wins and derives
 * `equipmentAccess`; a new `equipmentAccess` alone clears a saved list that no longer
 * matches it (the routine builder then falls back to the access level).
 */
function resolveEquipment(
  input: { equipment?: EquipmentItem[] | null; equipmentAccess?: EquipmentAccess | null },
  current: { equipment: string[] | null; equipmentAccess: EquipmentAccess | null },
): { equipment: EquipmentItem[] | null; equipmentAccess: EquipmentAccess | null } {
  if (input.equipment) {
    const items = normalizeEquipment(input.equipment);
    return { equipment: items, equipmentAccess: equipmentAccessFromItems(items) };
  }
  const saved = input.equipment === null ? null : ((current.equipment as EquipmentItem[] | null) ?? null);
  const access = pick(input.equipmentAccess, current.equipmentAccess);
  const keep = saved?.length && access !== null && equipmentAccessFromItems(saved) === access;
  return { equipment: keep ? saved : null, equipmentAccess: access };
}

/**
 * Goal fields after an update: a new `goals` list wins; a legacy `goal` alone becomes a
 * one-goal list. The stored `goal` is always the primary goal of the list.
 */
function resolveGoals(
  input: { goals?: Goal[]; goal?: Goal },
  current: { goal: Goal; goals: string[] | null },
): { goal: Goal; goals: string[] | null } {
  const list = input.goals ? normalizeGoals(input.goals) : input.goal ? [input.goal] : null;
  if (!list?.length) return { goal: current.goal, goals: current.goals };
  return { goal: resolvePrimaryGoal(list), goals: list };
}

/**
 * Updates the profile. `appendCoachNote` adds a dated line to the coach notes.
 * `daysPerWeek` always follows `trainingDays` when training days are known.
 * A new body weight is recorded as today's weigh-in (the weigh-in history is the source of
 * truth); the returned row carries the current body weight.
 */
export async function updateProfile(userId: string, raw: UpdateProfileInput): Promise<AthleteProfileRow> {
  const input = updateProfileSchema.parse(raw);
  return getDb().transaction((tx) => applyProfileUpdate(tx, userId, input));
}

async function applyProfileUpdate(db: DbExecutor, userId: string, input: ReturnType<typeof updateProfileSchema.parse>): Promise<AthleteProfileRow> {
  const current = await ensureProfileRow(db, userId);

  const trainingDays = input.trainingDays === undefined ? current.trainingDays : input.trainingDays && sortDays(input.trainingDays);
  let daysPerWeek = input.daysPerWeek ?? current.daysPerWeek;
  if (trainingDays?.length) {
    if (input.daysPerWeek !== undefined && input.trainingDays === undefined && input.daysPerWeek !== trainingDays.length) {
      throw new UserFacingError(
        `daysPerWeek (${input.daysPerWeek}) no coincide con los días de entrenamiento guardados (${trainingDays.length}): envía también trainingDays.`,
      );
    }
    daysPerWeek = trainingDays.length;
  }

  const equipment = resolveEquipment(input, current);
  const goals = resolveGoals(input, current);
  const listOrNull = <T>(values: T[] | null): T[] | null => (values?.length ? values : null);
  const motivations = input.motivations === undefined ? current.motivations : listOrNull(input.motivations);
  const focusAreas =
    input.focusAreas === undefined ? current.focusAreas : listOrNull(input.focusAreas && normalizeFocusAreas(input.focusAreas));

  let coachNotes = input.coachNotes ?? current.coachNotes;
  if (input.appendCoachNote) {
    const line = `- [${today()}] ${input.appendCoachNote}`;
    coachNotes = coachNotes.trim() ? `${coachNotes.trim()}\n${line}` : line;
  }

  const [updated] = await db
    .update(athleteProfile)
    .set({
      name: input.name ?? current.name,
      goal: goals.goal,
      goals: goals.goals,
      experience: input.experience ?? current.experience,
      bodyweightKg: pick(input.bodyweightKg, current.bodyweightKg),
      daysPerWeek,
      birthYear: pick(input.birthYear, current.birthYear),
      sex: pick(input.sex, current.sex),
      heightCm: pick(input.heightCm, current.heightCm),
      bodyFatPct: pick(input.bodyFatPct, current.bodyFatPct),
      activityLevel: pick(input.activityLevel, current.activityLevel),
      trainingDays: trainingDays?.length ? trainingDays : null,
      sessionMinutes: pick(input.sessionMinutes, current.sessionMinutes),
      equipmentAccess: equipment.equipmentAccess,
      equipment: equipment.equipment,
      motivations,
      focusAreas,
      targetWeightKg: pick(input.targetWeightKg, current.targetWeightKg),
      injuries: pick(input.injuries, current.injuries),
      coachNotes: coachNotes.slice(-5000),
      updatedAt: new Date(),
    })
    .where(and(eq(athleteProfile.id, current.id), eq(athleteProfile.userId, userId)))
    .returning();

  if (typeof input.bodyweightKg === "number") await recordWeightChange(db, userId, input.bodyweightKg, today());
  return withCurrentBodyweight(db, updated ?? current);
}

/** Training guidelines computed from the profile (pure domain rules). */
export function guidelinesForProfile(profile: AthleteProfileRow, date: string = today()): TrainingGuidelines {
  return buildTrainingGuidelines(
    {
      birthYear: profile.birthYear,
      sex: profile.sex,
      heightCm: profile.heightCm,
      weightKg: profile.bodyweightKg,
      bodyFatPct: profile.bodyFatPct,
      activityLevel: profile.activityLevel,
      goal: profile.goal,
      goals: goalsOf(profile),
      experience: profile.experience,
      daysPerWeek: profile.trainingDays?.length || profile.daysPerWeek,
      sessionMinutes: profile.sessionMinutes,
      injuries: profile.injuries,
      targetWeightKg: profile.targetWeightKg,
      startDate: date,
    },
    Number(date.slice(0, 4)),
  );
}

export type ProfileSummary = Pick<
  AthleteProfileRow,
  | "name"
  | "goal"
  | "experience"
  | "bodyweightKg"
  | "daysPerWeek"
  | "coachNotes"
  | "birthYear"
  | "sex"
  | "heightCm"
  | "bodyFatPct"
  | "activityLevel"
  | "trainingDays"
  | "sessionMinutes"
  | "equipmentAccess"
  | "injuries"
  | "targetWeightKg"
> & {
  /** Every chosen goal; `goal` is the primary one derived from them. */
  goals: Goal[];
  trainingDayNames: string[];
  onboardingCompleted: boolean;
  motivations: Motivation[];
  focusAreas: FocusArea[];
  equipment: EquipmentItem[];
};

export interface AthleteSummary {
  today: string;
  todayName: string;
  profile: ProfileSummary;
  guidelines: TrainingGuidelines;
  player: { level: number; xp: number };
  skills: { muscleGroup: string; level: number; xp: number }[];
  totalWorkouts: number;
  lastWorkoutDate: string | null;
  /** Consecutive scheduled training days completed (rest days and days before the routine don't break it). */
  streak: number;
  /** The most recent workout: exercises, sets, volume, XP, achievements and the athlete's note. */
  lastSession: WorkoutDigest | null;
  recentRecords: { title: string; unlockedAt: string }[];
  weeklyMissions: { weekKey: string; missions: Mission[] };
  activeRoutine: RoutineView | null;
  /** Current week of the active routine's 4-week mesocycle and when the next phase starts. Null without a routine. */
  mesocycle: (MesocyclePhase & { effort: string }) | null;
  /**
   * Body and watch data (Google Health sync + manual weigh-ins): weight trend, the last 7 days
   * of steps / sleep / resting HR / active minutes (null = no data) and today's recovery hint.
   */
  body: WatchSummaryForCoach;
  /** Number of friends in the app. The coach never reads anything else about other users. */
  friendsCount: number;
  /**
   * Gym attendance from the TNT door check-ins (counts only: no dates, times or member data).
   * Null when the athlete is not linked to TNT.
   */
  attendance: AttendanceForCoach | null;
}

export interface AttendanceForCoach {
  visitsThisMonth: number;
  visitsThisWeek: number;
  totalVisits: number;
  /** Weekly visits goal the athlete chose (1..7). */
  weeklyGoal: number;
  /** Consecutive weeks meeting the goal (the current week counts once met). */
  streakWeeks: number;
  bestStreakWeeks: number;
  /** Whether a missed week this month would still be covered by the monthly joker. */
  jokerAvailable: boolean;
}

/** Everything the coach (and the home screen) needs to know about the athlete right now. */
export async function getAthleteSummary(userId: string): Promise<AthleteSummary> {
  const db = getDb();
  const date = today();
  const [profile, player, skills, totalWorkouts, lastWorkoutDate, records, weeklyMissions, activeRoutine, streak, lastSession, cycle, body, friendIds, attendance] =
    await Promise.all([
      ensureProfileRow(db, userId).then((row) => withCurrentBodyweight(db, row)),
      getPlayerLevel(userId, db),
      getSkills(userId, db),
      countWorkouts(db, userId),
      getLastWorkoutDate(db, userId),
      listRecentRecords(userId, 8, db),
      getWeeklyMissions(userId, date, db),
      getActiveRoutine(userId),
      getTrainingStreak(userId, date, db),
      getLastSessionDigest(userId, db),
      getCycleStatus(userId, date),
      getWatchSummary(userId, date, db),
      listFriendIds(userId, db),
      getAttendance(userId, date, db),
    ]);
  return {
    today: date,
    todayName: DAY_NAMES_ES[isoDayOfWeek(date)] ?? "",
    profile: {
      name: profile.name,
      goal: profile.goal,
      goals: goalsOf(profile),
      experience: profile.experience,
      bodyweightKg: profile.bodyweightKg,
      daysPerWeek: profile.daysPerWeek,
      coachNotes: profile.coachNotes,
      birthYear: profile.birthYear,
      sex: profile.sex,
      heightCm: profile.heightCm,
      bodyFatPct: profile.bodyFatPct,
      activityLevel: profile.activityLevel,
      trainingDays: profile.trainingDays,
      trainingDayNames: (profile.trainingDays ?? []).map((d) => DAY_NAMES_ES[d] ?? ""),
      sessionMinutes: profile.sessionMinutes,
      equipmentAccess: profile.equipmentAccess,
      equipment: (profile.equipment ?? []) as EquipmentItem[],
      motivations: (profile.motivations ?? []) as Motivation[],
      focusAreas: (profile.focusAreas ?? []) as FocusArea[],
      targetWeightKg: profile.targetWeightKg,
      injuries: profile.injuries,
      onboardingCompleted: profile.onboardingCompletedAt !== null,
    },
    guidelines: guidelinesForProfile(profile, date),
    player: { level: player.level, xp: player.xp },
    skills: skills.filter((s) => s.xp > 0).map((s) => ({ muscleGroup: s.muscleGroup, level: s.level, xp: s.xp })),
    totalWorkouts,
    lastWorkoutDate,
    streak,
    lastSession,
    recentRecords: records.map((r) => ({ title: r.title, unlockedAt: r.unlockedAt.toISOString().slice(0, 10) })),
    weeklyMissions,
    activeRoutine,
    mesocycle: cycle ? { ...cycle.current, effort: effortText(cycle.current) } : null,
    body,
    friendsCount: friendIds.length,
    attendance: attendance
      ? {
          visitsThisMonth: attendance.visitsThisMonth,
          visitsThisWeek: attendance.visitsThisWeek,
          totalVisits: attendance.totalVisits,
          weeklyGoal: attendance.weeklyGoal,
          streakWeeks: attendance.streakWeeks,
          bestStreakWeeks: attendance.bestStreakWeeks,
          jokerAvailable: attendance.jokerAvailable,
        }
      : null,
  };
}
