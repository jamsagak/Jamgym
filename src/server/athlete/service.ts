import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { athleteProfile, type AthleteProfileRow } from "@/db/schema";
import { DAY_NAMES_ES, isoDayOfWeek } from "@/domain/dates";
import type { Mission } from "@/domain/missions";
import { today } from "../clock";
import { getPlayerLevel, getSkills, getWeeklyMissions, listRecentRecords } from "../gamification/service";
import { getActiveRoutine, type RoutineView } from "../routines/service";
import { updateProfileSchema, type UpdateProfileInput } from "../schemas";
import { countWorkouts, getLastWorkoutDate } from "../workouts/repository";
import { ensureProfileRow } from "./repository";

export async function getProfile(): Promise<AthleteProfileRow> {
  return ensureProfileRow(getDb());
}

/** Updates the profile. `appendCoachNote` adds a dated line to the coach notes. */
export async function updateProfile(raw: UpdateProfileInput): Promise<AthleteProfileRow> {
  const input = updateProfileSchema.parse(raw);
  const db = getDb();
  const current = await ensureProfileRow(db);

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
      bodyweightKg: input.bodyweightKg === undefined ? current.bodyweightKg : input.bodyweightKg,
      daysPerWeek: input.daysPerWeek ?? current.daysPerWeek,
      coachNotes: coachNotes.slice(-5000),
      updatedAt: new Date(),
    })
    .where(eq(athleteProfile.id, current.id))
    .returning();
  return updated ?? current;
}

export interface AthleteSummary {
  today: string;
  todayName: string;
  profile: Pick<AthleteProfileRow, "name" | "goal" | "experience" | "bodyweightKg" | "daysPerWeek" | "coachNotes">;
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
    },
    player: { level: player.level, xp: player.xp },
    skills: skills.filter((s) => s.xp > 0).map((s) => ({ muscleGroup: s.muscleGroup, level: s.level, xp: s.xp })),
    totalWorkouts,
    lastWorkoutDate,
    recentRecords: records.map((r) => ({ title: r.title, unlockedAt: r.unlockedAt.toISOString().slice(0, 10) })),
    weeklyMissions,
    activeRoutine,
  };
}
