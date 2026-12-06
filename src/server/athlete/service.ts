import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { athleteProfile, type AthleteProfileRow } from "@/db/schema";
import { buildTrainingGuidelines, type TrainingGuidelines } from "@/domain/bodyMetrics";
import { DAY_NAMES_ES, isoDayOfWeek } from "@/domain/dates";
import type { Mission } from "@/domain/missions";
import { today } from "../clock";
import { UserFacingError } from "../errors";
import { getPlayerLevel, getSkills, getWeeklyMissions, listRecentRecords } from "../gamification/service";
import { getActiveRoutine, type RoutineView } from "../routines/service";
import { updateProfileSchema, type UpdateProfileInput } from "../schemas";
import { countWorkouts, getLastWorkoutDate } from "../workouts/repository";
import { ensureProfileRow } from "./repository";

export async function getProfile(): Promise<AthleteProfileRow> {
  return ensureProfileRow(getDb());
}

const pick = <T>(value: T | undefined, current: T): T => (value === undefined ? current : value);

export const sortDays = (days: number[]): number[] => [...new Set(days)].sort((a, b) => a - b);

/**
 * Updates the profile. `appendCoachNote` adds a dated line to the coach notes.
 * `daysPerWeek` always follows `trainingDays` when training days are known.
 */
export async function updateProfile(raw: UpdateProfileInput): Promise<AthleteProfileRow> {
  const input = updateProfileSchema.parse(raw);
  const db = getDb();
  const current = await ensureProfileRow(db);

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

  let coachNotes = input.coachNotes ?? current.coachNotes;
  if (input.appendCoachNote) {
    const line = `- [${today()}] ${input.appendCoachNote}`;
    coachNotes = coachNotes.trim() ? `${coachNotes.trim()}\n${line}` : line;
  }

  const [updated] = await db
    .update(athleteProfile)
    .set({
      name: input.name ?? current.name,
      goal: input.goal ?? current.goal,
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
      equipmentAccess: pick(input.equipmentAccess, current.equipmentAccess),
      injuries: pick(input.injuries, current.injuries),
      coachNotes: coachNotes.slice(-5000),
      updatedAt: new Date(),
    })
    .where(eq(athleteProfile.id, current.id))
    .returning();
  return updated ?? current;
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
      experience: profile.experience,
      daysPerWeek: profile.trainingDays?.length || profile.daysPerWeek,
      sessionMinutes: profile.sessionMinutes,
      injuries: profile.injuries,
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
> & { trainingDayNames: string[]; onboardingCompleted: boolean };

export interface AthleteSummary {
  today: string;
  todayName: string;
  profile: ProfileSummary;
  guidelines: TrainingGuidelines;
  player: { level: number; xp: number };
  skills: { muscleGroup: string; level: number; xp: number }[];
  totalWorkouts: number;
  lastWorkoutDate: string | null;
  recentRecords: { title: string; unlockedAt: string }[];
  weeklyMissions: { weekKey: string; missions: Mission[] };
  activeRoutine: RoutineView | null;
}

/** Everything the coach (and the home screen) needs to know about the athlete right now. */
export async function getAthleteSummary(): Promise<AthleteSummary> {
  const db = getDb();
  const date = today();
  const [profile, player, skills, totalWorkouts, lastWorkoutDate, records, weeklyMissions, activeRoutine] =
    await Promise.all([
      ensureProfileRow(db),
      getPlayerLevel(db),
      getSkills(db),
      countWorkouts(db),
      getLastWorkoutDate(db),
      listRecentRecords(8, db),
      getWeeklyMissions(date, db),
      getActiveRoutine(),
    ]);
  return {
    today: date,
    todayName: DAY_NAMES_ES[isoDayOfWeek(date)] ?? "",
    profile: {
      name: profile.name,
      goal: profile.goal,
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
      injuries: profile.injuries,
      onboardingCompleted: profile.onboardingCompletedAt !== null,
    },
    guidelines: guidelinesForProfile(profile, date),
    player: { level: player.level, xp: player.xp },
    skills: skills.filter((s) => s.xp > 0).map((s) => ({ muscleGroup: s.muscleGroup, level: s.level, xp: s.xp })),
    totalWorkouts,
    lastWorkoutDate,
    recentRecords: records.map((r) => ({ title: r.title, unlockedAt: r.unlockedAt.toISOString().slice(0, 10) })),
    weeklyMissions,
    activeRoutine,
  };
}
