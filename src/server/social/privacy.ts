/** Privacy settings for friends (one optional row per user; defaults in domain/privacy.ts). */
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, type DbExecutor } from "@/db/client";
import { userPrivacy, type UserPrivacyRow } from "@/db/schema";
import { ACTIVITY_VISIBILITY, DEFAULT_PRIVACY, type PrivacySettings } from "@/domain/privacy";
import { UserFacingError } from "../errors";
import { memoizePoolRead } from "../requestMemo";

/** A stored row as settings; no row means the defaults. */
export function privacySettingsFromRow(row: UserPrivacyRow | undefined): PrivacySettings {
  if (!row) return { ...DEFAULT_PRIVACY };
  return {
    activityVisibility: (ACTIVITY_VISIBILITY as readonly string[]).includes(row.activityVisibility) ? row.activityVisibility : "friends",
    shareRoutine: row.shareRoutine,
    shareAchievements: row.shareAchievements,
    shareWorkouts: row.shareWorkouts,
    shareBodyWeight: row.shareBodyWeight,
    discoverable: row.discoverable,
    showInGymRankings: row.showInGymRankings,
  };
}

/** Memoised per page render on the pool (requestMemo.ts). */
const privacyRowOf = memoizePoolRead(async (db: DbExecutor, userId: string): Promise<UserPrivacyRow | undefined> => {
  const [row] = await db.select().from(userPrivacy).where(eq(userPrivacy.userId, userId)).limit(1);
  return row;
});

export async function getPrivacySettings(userId: string, db: DbExecutor = getDb()): Promise<PrivacySettings> {
  return privacySettingsFromRow(await privacyRowOf(db, userId));
}

/** Settings of several users at once, in one query (missing rows → defaults). */
export async function getPrivacySettingsMap(userIds: string[], db: DbExecutor = getDb()): Promise<Map<string, PrivacySettings>> {
  const ids = [...new Set(userIds)];
  if (!ids.length) return new Map();
  const rows = await db.select().from(userPrivacy).where(inArray(userPrivacy.userId, ids));
  const byUser = new Map(rows.map((r) => [r.userId, r]));
  return new Map(ids.map((id) => [id, privacySettingsFromRow(byUser.get(id))]));
}

export const updatePrivacySchema = z
  .object({
    activityVisibility: z.enum(ACTIVITY_VISIBILITY).optional(),
    shareRoutine: z.boolean().optional(),
    shareAchievements: z.boolean().optional(),
    shareWorkouts: z.boolean().optional(),
    shareBodyWeight: z.boolean().optional(),
    discoverable: z.boolean().optional(),
    showInGymRankings: z.boolean().optional(),
    /** Must be true to turn shareBodyWeight on (the UI shows a warning first). */
    confirmBodyShare: z.boolean().optional(),
  })
  .strict();
export type UpdatePrivacyInput = z.input<typeof updatePrivacySchema>;

/** Updates the given settings. Turning the body weight trend on needs `confirmBodyShare: true`. */
export async function updatePrivacySettings(userId: string, raw: UpdatePrivacyInput): Promise<PrivacySettings> {
  const input = updatePrivacySchema.parse(raw);
  if (input.shareBodyWeight === true && input.confirmBodyShare !== true) {
    throw new UserFacingError("Para compartir tu peso tienes que confirmar el aviso de privacidad.");
  }
  const current = await getPrivacySettings(userId);
  const next: PrivacySettings = {
    activityVisibility: input.activityVisibility ?? current.activityVisibility,
    shareRoutine: input.shareRoutine ?? current.shareRoutine,
    shareAchievements: input.shareAchievements ?? current.shareAchievements,
    shareWorkouts: input.shareWorkouts ?? current.shareWorkouts,
    shareBodyWeight: input.shareBodyWeight ?? current.shareBodyWeight,
    discoverable: input.discoverable ?? current.discoverable,
    showInGymRankings: input.showInGymRankings ?? current.showInGymRankings,
  };
  const bodyShareConfirmedAt = input.shareBodyWeight === true ? new Date() : undefined;
  const values = { ...next, updatedAt: new Date(), ...(bodyShareConfirmedAt ? { bodyShareConfirmedAt } : {}) };
  await getDb()
    .insert(userPrivacy)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: userPrivacy.userId, set: values });
  return next;
}
