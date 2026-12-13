/**
 * Body weight has one source of truth: the weigh-in history (`body_weight_logs`). Every
 * writer adds a weigh-in (the scale on Cuerpo, onboarding, the Perfil form, the coach) and
 * `athlete_profile.bodyweight_kg` is only a copy of the latest one, kept for the rows that
 * predate any weigh-in. Readers ask here: the latest weigh-in, else the profile value.
 */
import { and, desc, eq } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { athleteProfile, bodyWeightLogs, type AthleteProfileRow } from "@/db/schema";
import { currentBodyweightKg } from "@/domain/health";
import { ensureProfileRow } from "../athlete/repository";
import { memoizePoolRead } from "../requestMemo";
import { getLatestWeightLog } from "./repository";

/** Latest weigh-in, read once per page render. */
export const getLatestWeighIn = memoizePoolRead(getLatestWeightLog);

/** The user's current body weight: latest weigh-in, else the profile value (null when unknown). */
export async function getCurrentBodyweightKg(db: DbExecutor, userId: string, profileKg: number | null): Promise<number | null> {
  const latest = await getLatestWeighIn(db, userId);
  return currentBodyweightKg(latest?.weightKg ?? null, profileKg);
}

/** The profile with `bodyweightKg` replaced by the current body weight. */
export async function withCurrentBodyweight<P extends Pick<AthleteProfileRow, "userId" | "bodyweightKg">>(db: DbExecutor, profile: P): Promise<P> {
  const bodyweightKg = await getCurrentBodyweightKg(db, profile.userId, profile.bodyweightKg);
  return bodyweightKg === profile.bodyweightKg ? profile : { ...profile, bodyweightKg };
}

/** Keeps the profile's copy of the body weight equal to the latest weigh-in. */
export async function syncProfileWeight(db: DbExecutor, userId: string): Promise<void> {
  const latest = await getLatestWeightLog(db, userId);
  if (!latest) return;
  await ensureProfileRow(db, userId);
  await db
    .update(athleteProfile)
    .set({ bodyweightKg: latest.weightKg, updatedAt: new Date() })
    .where(eq(athleteProfile.userId, userId));
}

/**
 * Records a body weight entered outside the scale screen (onboarding, the Perfil form, the
 * coach) as a manual weigh-in on `measuredOn`. Several edits on one day keep a single entry:
 * the day's manual weigh-in is corrected instead of piling up. Then syncs the profile copy.
 * Call it inside the caller's transaction.
 */
export async function recordWeighIn(db: DbExecutor, userId: string, weightKg: number, measuredOn: string): Promise<void> {
  const [sameDay] = await db
    .select({ id: bodyWeightLogs.id })
    .from(bodyWeightLogs)
    .where(and(eq(bodyWeightLogs.userId, userId), eq(bodyWeightLogs.measuredOn, measuredOn), eq(bodyWeightLogs.source, "manual")))
    .orderBy(desc(bodyWeightLogs.createdAt))
    .limit(1);
  if (sameDay) {
    await db.update(bodyWeightLogs).set({ weightKg }).where(eq(bodyWeightLogs.id, sameDay.id));
  } else {
    await db.insert(bodyWeightLogs).values({ userId, measuredOn, weightKg, source: "manual" });
  }
  await syncProfileWeight(db, userId);
}

/**
 * Records `weightKg` as `measuredOn`'s weigh-in unless it is already the latest weigh-in
 * (saving a form or repeating the questionnaire without touching the weight adds nothing).
 */
export async function recordWeightChange(db: DbExecutor, userId: string, weightKg: number, measuredOn: string): Promise<void> {
  const latest = await getLatestWeightLog(db, userId);
  if (latest && latest.weightKg === weightKg) {
    await syncProfileWeight(db, userId);
    return;
  }
  await recordWeighIn(db, userId, weightKg, measuredOn);
}
