/** Shared setup for the integration tests (real Postgres, wiped on every run). */

/** Every table, for `truncate … restart identity cascade`. */
export const ALL_TABLES =
  "notifications, friendships, user_blocks, user_privacy, achievements, strength_sets, cardio_logs, workouts, body_weight_logs, daily_metrics, health_connections, routines, chat_messages, coach_usage_events, athlete_profile, exercises, oauth_tokens, invites, accounts, sessions, verification_tokens, users";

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
