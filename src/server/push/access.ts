/**
 * Who may receive pushes: members the membership gate (users/membershipGate.ts) would block get
 * none (no reminders, motivation, social pushes or campaigns). The gate itself runs per request
 * and may ask TNT; pushes go to batches of people, so this is the same rule read from what is
 * already stored, in SQL (one query per batch, no per-person loop):
 *
 * - TNT off → nobody is blocked.
 * - Bypass (never blocked): admins / owner (users.is_owner, ADMIN_EMAILS), an active trainer
 *   role (trainer_profiles not revoked), active TNT staff (tnt_identity_checks within the gate's
 *   72 h grace) and manual invites.
 * - Otherwise blocked: an active TNT link whose cached membership (tnt_membership_cache) is not
 *   current: `isCurrent` false or missing, or no cache row (TNT no longer knows the member); and
 *   people with no active link but a revoked one (they were members and must link again).
 *
 * The cache is the one the gate refreshes whenever the person opens the app, so a member who
 * pays and comes back gets pushes again from then on. Blocking never deletes anything: their
 * devices and preferences stay.
 */
import { sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { DbExecutor } from "@/db/client";
import { invites, tntIdentityChecks, tntMemberLinks, tntMembershipCache, trainerProfiles, users } from "@/db/schema";
import { adminEmails } from "@/lib/auth";
import { getTntGateway } from "../tnt/gateway";
import { STAFF_BYPASS_GRACE_MS } from "../users/membershipGate";

/** Whether the membership gate applies at all (TNT configured). */
const gateApplies = () => getTntGateway().kind !== "disabled";

/**
 * Whether the `users` row aliased `u` is blocked by the membership gate (see the module
 * comment). Only valid inside a query that names the users table `u`.
 */
function blockedUser(now: Date): SQL {
  const email = sql`lower(btrim(coalesce(u.email, '')))`;
  const admins = adminEmails();
  const isAdmin = admins.length ? sql`(u.is_owner or ${email} in (${sql.join(admins.map((a) => sql`${a}`), sql`, `)}))` : sql`u.is_owner`;
  const staffSince = new Date(now.getTime() - STAFF_BYPASS_GRACE_MS).toISOString();
  const activeLink = sql`exists (select 1 from ${tntMemberLinks} l where l.user_id = u.id and l.revoked_at is null)`;
  return sql`(
    not ${isAdmin}
    and not exists (select 1 from ${trainerProfiles} t where t.user_id = u.id and t.revoked_at is null)
    and not exists (select 1 from ${invites} v where v.email = ${email})
    and not exists (
      select 1 from ${tntIdentityChecks} i
      where i.email = ${email} and i.staff_active and i.checked_at > ${staffSince}::timestamptz
    )
    and (
      exists (
        select 1 from ${tntMemberLinks} l
        where l.user_id = u.id and l.revoked_at is null
          and not exists (
            select 1 from ${tntMembershipCache} c
            where c.user_id = l.user_id and c.tnt_member_id = l.tnt_member_id
              and (c.summary -> 'membership' ->> 'isCurrent') = 'true'
          )
      )
      or (
        not ${activeLink}
        and exists (select 1 from ${tntMemberLinks} l where l.user_id = u.id and l.revoked_at is not null)
      )
    )
  )`;
}

/**
 * Condition on a user id column (`users.id`, `push_subscriptions.user_id`…): true when that
 * person may receive pushes. undefined (no condition) when TNT is off.
 */
export function pushAllowedFor(userId: AnyPgColumn | SQL, now: Date = new Date()): SQL | undefined {
  if (!gateApplies()) return undefined;
  return sql`not exists (select 1 from ${users} u where u.id = ${userId} and ${blockedUser(now)})`;
}

/** The people of `userIds` the membership gate blocks (one query; empty when TNT is off). */
export async function pushBlockedUsers(db: DbExecutor, userIds: readonly string[], now: Date = new Date()): Promise<Set<string>> {
  if (!userIds.length || !gateApplies()) return new Set();
  const rows = await db.execute<{ id: string }>(
    sql`select u.id from ${users} u where u.id in (${sql.join(
      userIds.map((id) => sql`${id}::uuid`),
      sql`, `,
    )}) and ${blockedUser(now)}`,
  );
  return new Set(rows.map((r) => r.id));
}
