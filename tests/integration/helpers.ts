/** Shared setup for the integration tests (real Postgres, wiped on every run). */

/** Every table, for `truncate … restart identity cascade`. */
export const ALL_TABLES =
  "push_campaigns, push_log, push_subscriptions, notification_preferences, gym_visits, attendance_goals, login_challenges, rate_limit_events, user_avatars, training_invites, consistency_challenges, trainer_audit_log, admin_audit_log, trainer_members, trainer_templates, pending_trainer_routines, trainer_profiles, tnt_membership_cache, tnt_link_challenges, tnt_member_links, tnt_identity_checks, notifications, friendships, user_blocks, user_privacy, achievements, strength_sets, cardio_logs, workouts, body_weight_logs, daily_metrics, health_connections, routines, chat_messages, coach_usage_events, athlete_profile, exercises, exercise_media, oauth_tokens, invites, accounts, sessions, verification_tokens, users";

/**
 * Truncates `tables` (default: every table). trainer_audit_log and admin_audit_log reject
 * TRUNCATE in production (append-only triggers), so tests disable those triggers inside the
 * same transaction (table owner only; they are re-enabled before commit).
 */
export async function truncateTables(tables: string = ALL_TABLES): Promise<void> {
  const { getDb } = await import("@/db/client");
  const { sql } = await import("drizzle-orm");
  await getDb().transaction(async (tx) => {
    await tx.execute(sql.raw(`alter table trainer_audit_log disable trigger trainer_audit_log_no_truncate`));
    await tx.execute(sql.raw(`alter table admin_audit_log disable trigger admin_audit_log_no_truncate`));
    await tx.execute(sql.raw(`truncate table ${tables} restart identity cascade`));
    await tx.execute(sql.raw(`alter table admin_audit_log enable trigger admin_audit_log_no_truncate`));
    await tx.execute(sql.raw(`alter table trainer_audit_log enable trigger trainer_audit_log_no_truncate`));
  });
}

/** Inserts a user (as Google sign-in would) and returns its id. Emails use reserved example domains. */
export async function createTestUser(email: string, username?: string): Promise<string> {
  const { getDb } = await import("@/db/client");
  const { users } = await import("@/db/schema");
  const [row] = await getDb()
    .insert(users)
    .values({ email, name: email.split("@")[0], username: username ?? null })
    .returning();
  if (!row) throw new Error("user insert returned no row");
  return row.id;
}

/**
 * Runs `fn` with the app clock (JS `Date` only: timers and the database clock stay real) set
 * to noon of `date`. Fixtures use it to log history older than the 7-day backdating window,
 * the way it was logged on the day.
 */
export async function onDate<T>(date: string, fn: () => Promise<T>): Promise<T> {
  const { vi } = await import("vitest");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${date}T12:00:00`));
  try {
    return await fn();
  } finally {
    vi.useRealTimers();
  }
}

