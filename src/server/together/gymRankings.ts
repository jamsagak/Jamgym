/**
 * Sede ("Tu sede") and global rankings of the "Tabla de posiciones": TNT-linked members ranked
 * by gym-visit days in the current calendar month (rules in domain/gymRankings.ts).
 *
 * Who takes part: everyone with an ACTIVE TNT link, except members whose cached membership TNT
 * reports as not current (like the username search), whoever set their activity to "nobody"
 * or turned off "Aparecer en rankings de sede y global" (domain/privacy.ts
 * appearsInGymRankings, mirrored in SQL below), and anyone with a block between them and the
 * viewer. Trainers (an active trainer_profiles row, revoked_at null) train too but never take
 * part in any ranking (owner rule): they are left out of the rows AND the totals, and a
 * trainer viewer sees the ranking without a row of their own. "Tu sede" keeps the members whose home branch is in the viewer's DISTRICT (the owner
 * divides sedes by district, so two branches of one district are one sede) or, when TNT gives
 * no district, is the viewer's very branch (tnt_membership_cache.home_gym_id / _district, copied
 * from the TNT snapshot on every refresh).
 *
 * Everything is aggregated in SQL and bounded to the month, in ONE query: visits and on-time
 * trained days are counted with GROUP BY over the participants (no per-member subqueries; the
 * sede filters on the indexed tnt_membership_cache.home_gym_district_key, so the planner knows
 * how many members it holds), rank() and the row position are window functions, and only the
 * first GYM_RANKING_TOP rows plus the viewer's row leave the database.
 *
 * Freshness: each member's visits are only as fresh as their last TNT sync (it runs when THEY
 * open the app, src/server/attendance), so someone who has not opened it lately may show
 * fewer visits than they made.
 *
 * Privacy of the payload: people who are not the viewer's friends carry only a masked name
 * ("Javier M.", or "Socio" when the stored name is really a handle such as the email local part,
 * see domain maskedName), their avatar and, in the global ranking, their branch district; never
 * a username, profile link, user id, member code, QR, DNI, TNT photo or email.
 */
import { and, eq, isNull, sql, type SQL } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { tntMemberLinks, tntMembershipCache, trainerProfiles, userBlocks, userPrivacy, users } from "@/db/schema";
import {
  branchLabel,
  GYM_RANKING_TOP,
  maskedName,
  rankingMonth,
  type GymRankingScope,
  type RankingMonth,
} from "@/domain/gymRankings";
import { appearsInGymRankings, ACTIVITY_VISIBILITY, DEFAULT_PRIVACY, type ActivityVisibility } from "@/domain/privacy";
import { visitDaysByUserSql } from "../attendance/repository";
import { today } from "../clock";
import { listFriendIds } from "../social/access";
import { getTntGateway } from "../tnt/gateway";
import { customAvatarColumns, personImage } from "../users/avatars";
import { onTimeTrainedDaysByUserSql } from "../workouts/repository";

/** The viewer's standing for the sede and global rankings. */
export type GymRankingAccess =
  /** The TNT integration is off: only the friends ranking exists. */
  | { tnt: "disabled" }
  /** No active TNT link: sede and global invite to link the membership. */
  | { tnt: "unlinked" }
  | {
      tnt: "linked";
      /** The viewer's home branch (null until TNT gave one). `label` is its district. */
      branch: GymBranch | null;
      /** False when the viewer's privacy, a membership that is not current or the trainer role keeps them out. */
      listed: boolean;
      /**
       * False when TNT reports the viewer's membership as not current (lapsed): they are out of
       * these rankings until they renew it (like the username search). True without a snapshot.
       */
      membershipCurrent: boolean;
      /** The viewer holds an active trainer role: trainers never take part in rankings. */
      trainer: boolean;
    };

/** A home branch: TNT id, its district (null when TNT gives none) and its label (district, else name). */
export interface GymBranch {
  id: string;
  district: string | null;
  label: string;
}

/** One row of a sede or global ranking (no internal ids). */
export interface GymRankingEntry {
  /** Competition ranking (1, 2, 2, 4). */
  rank: number;
  /** Visit days in the month. */
  count: number;
  /** The viewer's own row. */
  self: boolean;
  /** One of the viewer's friends (shown with their normal name and profile link). */
  friend: boolean;
  /** The display name for the viewer and friends; "Javier M." for everyone else. */
  name: string;
  /** Only for the viewer and friends (avatar tone, profile link); null for everyone else. */
  username: string | null;
  image: string | null;
  /** Global ranking only: the member's branch, by district. */
  district: string | null;
}

export type GymRanking =
  | { scope: GymRankingScope; state: "disabled" }
  | { scope: GymRankingScope; state: "unlinked" }
  /** "Tu sede" while TNT has not told the viewer's home branch yet. */
  | { scope: GymRankingScope; state: "no_branch" }
  | {
      scope: GymRankingScope;
      state: "ok";
      month: RankingMonth;
      /** Sede: the branch district; null in the global ranking. */
      branch: string | null;
      /** Everyone ranked. */
      total: number;
      /** The first GYM_RANKING_TOP rows (ties may hold more than three ranks of 1). */
      top: GymRankingEntry[];
      /** The viewer's row (null when their privacy or the trainer role keeps them out). */
      viewer: GymRankingEntry | null;
    };

/** What the viewer's sede and global rankings can show (one query; TNT off → disabled). */
export async function getGymRankingAccess(viewerId: string, db: DbExecutor = getDb()): Promise<GymRankingAccess> {
  if (getTntGateway().kind === "disabled") return { tnt: "disabled" };
  const [row] = await db
    .select({
      homeGymId: tntMembershipCache.homeGymId,
      homeGymName: tntMembershipCache.homeGymName,
      homeGymDistrict: tntMembershipCache.homeGymDistrict,
      isCurrent: sql<string | null>`${tntMembershipCache.summary} -> 'membership' ->> 'isCurrent'`,
      activityVisibility: userPrivacy.activityVisibility,
      showInGymRankings: userPrivacy.showInGymRankings,
      trainer: sql<boolean>`${trainerProfiles.userId} is not null`,
    })
    .from(tntMemberLinks)
    .leftJoin(
      tntMembershipCache,
      and(eq(tntMembershipCache.userId, tntMemberLinks.userId), eq(tntMembershipCache.tntMemberId, tntMemberLinks.tntMemberId)),
    )
    .leftJoin(userPrivacy, eq(userPrivacy.userId, tntMemberLinks.userId))
    .leftJoin(trainerProfiles, and(eq(trainerProfiles.userId, tntMemberLinks.userId), isNull(trainerProfiles.revokedAt)))
    .where(and(eq(tntMemberLinks.userId, viewerId), isNull(tntMemberLinks.revokedAt)))
    .limit(1);
  if (!row) return { tnt: "unlinked" };
  const label = branchLabel({ district: row.homeGymDistrict, name: row.homeGymName });
  const activityVisibility: ActivityVisibility = (ACTIVITY_VISIBILITY as readonly string[]).includes(row.activityVisibility ?? "")
    ? row.activityVisibility!
    : DEFAULT_PRIVACY.activityVisibility;
  // The same rule as the ranking query: only an explicit "false" counts as lapsed.
  const membershipCurrent = row.isCurrent !== "false";
  const trainer = row.trainer === true;
  return {
    tnt: "linked",
    branch: row.homeGymId && label ? { id: row.homeGymId, district: row.homeGymDistrict, label } : null,
    listed:
      membershipCurrent &&
      !trainer &&
      appearsInGymRankings({ activityVisibility, showInGymRankings: row.showInGymRankings ?? DEFAULT_PRIVACY.showInGymRankings }),
    membershipCurrent,
    trainer,
  };
}

/**
 * The ranking of `month` as one query: `rows` picks which ranked rows come back ("top" → the
 * first GYM_RANKING_TOP rows plus the viewer's row; "viewer" → only the viewer's row), ordered
 * by position. Participants are described in the module comment; `branch` keeps one sede ("Tu
 * sede"): its branch id or its district (normalized key), or the branch itself without a
 * district.
 *
 * Plan shape (no per-member subqueries): `hidden` (the viewer's blocks both ways) and active
 * trainers (NOT EXISTS on the trainer_profiles primary key) are anti joins, `visits` and `trained` are GROUP BY aggregates over the participants (semi-joins), and
 * `ranked` computes the competition rank (score, then trained days), the position (rank, then
 * username, then id: the order rows are listed in) and the participant count with window
 * functions over the same sort.
 */
function rankingSql(viewerId: string, month: RankingMonth, branch: Pick<GymBranch, "id" | "district"> | null, rows: "top" | "viewer"): SQL {
  const common = sql`coalesce(c.summary -> 'membership' ->> 'isCurrent', 'true') <> 'false'
        and coalesce(p.activity_visibility, 'friends') <> 'nobody'
        and coalesce(p.show_in_gym_rankings, true)`;
  // Trainers never take part in rankings (owner rule): an anti join on the primary key.
  const notTrainer = (userId: SQL) =>
    sql`not exists (select 1 from ${trainerProfiles} tp where tp.user_id = ${userId} and tp.revoked_at is null)`;
  // Global: every active link, with or without a snapshot. Sede: the snapshots of the sede (by
  // branch id or district key) whose link is active. The sede starts from the snapshot and
  // checks the link with EXISTS: joining on (user_id, tnt_member_id) makes the planner multiply
  // both selectivities and expect ONE member, which turned every count into a per-member loop.
  const eligible = !branch
    ? sql`select l.user_id
      from ${tntMemberLinks} l
      left join ${tntMembershipCache} c on c.user_id = l.user_id and c.tnt_member_id = l.tnt_member_id
      left join ${userPrivacy} p on p.user_id = l.user_id
      where l.revoked_at is null
        and ${common}
        and ${notTrainer(sql`l.user_id`)}
        and not exists (select 1 from hidden h where h.user_id = l.user_id)`
    : sql`select c.user_id
      from ${tntMembershipCache} c
      left join ${userPrivacy} p on p.user_id = c.user_id
      where ${
        branch.district
          ? sql`(c.home_gym_id = ${branch.id} or c.home_gym_district_key = lower(btrim(${branch.district}::text)))`
          : sql`c.home_gym_id = ${branch.id}`
      }
        and exists (
          select 1 from ${tntMemberLinks} l
          where l.user_id = c.user_id and l.tnt_member_id = c.tnt_member_id and l.revoked_at is null
        )
        and ${common}
        and ${notTrainer(sql`c.user_id`)}
        and not exists (select 1 from hidden h where h.user_id = c.user_id)`;
  const ids = sql`select user_id from eligible`;
  const pick = rows === "top" ? sql`r.pos <= ${GYM_RANKING_TOP} or r.user_id = ${viewerId}` : sql`r.user_id = ${viewerId}`;
  return sql`with hidden as (
      select ${userBlocks.blockedId} as user_id from ${userBlocks} where ${userBlocks.blockerId} = ${viewerId}
      union
      select ${userBlocks.blockerId} from ${userBlocks} where ${userBlocks.blockedId} = ${viewerId}
    ),
    eligible as (${eligible}),
    visits as (${visitDaysByUserSql(ids, month.start, month.end)}),
    trained as (${onTimeTrainedDaysByUserSql(ids, month.start, month.end)}),
    ranked as (
      select e.user_id,
        coalesce(v.days, 0) as score,
        (rank() over (order by coalesce(v.days, 0) desc, coalesce(t.days, 0) desc))::int as rank,
        row_number() over (order by coalesce(v.days, 0) desc, coalesce(t.days, 0) desc, lower(coalesce(u.username, '')), e.user_id) as pos,
        (count(*) over ())::int as total
      from eligible e
      join ${users} u on u.id = e.user_id
      left join visits v on v.user_id = e.user_id
      left join trained t on t.user_id = e.user_id
    )
    select r.user_id, r.score, r.rank, r.pos::int as pos, r.total,
      ${users.name} as name, ${users.username} as username, ${users.image} as image,
      coalesce(lower(btrim(${users.name})) = lower(split_part(${users.email}, '@', 1)), false) as name_from_email,
      ${customAvatarColumns.customAvatarId} as custom_avatar_id,
      ${customAvatarColumns.customAvatarVersion} as custom_avatar_version,
      ${tntMembershipCache.homeGymDistrict} as home_gym_district,
      ${tntMembershipCache.homeGymName} as home_gym_name
    from ranked r
    join ${users} on ${users.id} = r.user_id
    left join ${tntMembershipCache} on ${tntMembershipCache.userId} = r.user_id
    where ${pick}
    order by r.pos`;
}

interface RankedRow extends Record<string, unknown> {
  user_id: string;
  score: number;
  rank: number;
  /** 1-based row position (rank, then username, then id). */
  pos: number;
  total: number;
  name: string | null;
  username: string | null;
  image: string | null;
  name_from_email: boolean;
  custom_avatar_id: string | null;
  custom_avatar_version: number | null;
  home_gym_district: string | null;
  home_gym_name: string | null;
}

/** The viewer's rank, score and the number of participants in `scope` for `month`; null when not ranked. */
export async function gymRankingPlace(
  viewerId: string,
  scope: GymRankingScope,
  month: RankingMonth,
  db: DbExecutor = getDb(),
): Promise<{ rank: number; score: number; participants: number; branch: string | null } | null> {
  const access = await getGymRankingAccess(viewerId, db);
  if (access.tnt !== "linked" || !access.listed) return null;
  const branch = scope === "sede" ? access.branch : null;
  if (scope === "sede" && !branch) return null;
  const rows = await db.execute<RankedRow>(rankingSql(viewerId, month, branch, "viewer"));
  const row = rows[0];
  if (!row) return null;
  return { rank: Number(row.rank), score: Number(row.score), participants: Number(row.total), branch: scope === "sede" ? (access.branch?.label ?? null) : null };
}

/**
 * The sede or global ranking of the month of `date` for the viewer: the top
 * GYM_RANKING_TOP rows and the viewer's own row (even far below the top), from one query.
 */
export async function getGymRanking(
  viewerId: string,
  scope: GymRankingScope,
  date: string = today(),
  db: DbExecutor = getDb(),
  access?: GymRankingAccess,
): Promise<GymRanking> {
  const standing = access ?? (await getGymRankingAccess(viewerId, db));
  if (standing.tnt === "disabled") return { scope, state: "disabled" };
  if (standing.tnt === "unlinked") return { scope, state: "unlinked" };
  if (scope === "sede" && !standing.branch) return { scope, state: "no_branch" };
  const month = rankingMonth(date);
  const [rows, friendIds] = await Promise.all([
    db.execute<RankedRow>(rankingSql(viewerId, month, scope === "sede" ? standing.branch : null, "top")),
    listFriendIds(viewerId, db),
  ]);
  const friends = new Set(friendIds);
  const toEntry = (r: RankedRow): GymRankingEntry => {
    const self = r.user_id === viewerId;
    const friend = !self && friends.has(r.user_id);
    const known = self || friend;
    const username = r.username ?? "";
    // A first name equal to the username would hand non-friends the handle: mask it as a handle too.
    const firstWord = r.name?.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
    const handle = r.name_from_email === true || (firstWord !== "" && firstWord === username.toLowerCase());
    return {
      rank: Number(r.rank),
      count: Number(r.score),
      self,
      friend,
      name: known ? r.name?.trim() || `@${username}` : maskedName(r.name, handle),
      username: known ? username : null,
      image: personImage({ image: r.image, customAvatarId: r.custom_avatar_id, customAvatarVersion: r.custom_avatar_version }),
      district: scope === "global" ? branchLabel({ district: r.home_gym_district, name: r.home_gym_name }) : null,
    };
  };
  // Rows come ordered by position; the viewer's row is among them when they are ranked.
  const topRows = rows.filter((r) => Number(r.pos) <= GYM_RANKING_TOP);
  const viewerRow = rows.find((r) => r.user_id === viewerId) ?? null;
  return {
    scope,
    state: "ok",
    month,
    branch: scope === "sede" ? standing.branch!.label : null,
    total: Number(topRows[0]?.total ?? viewerRow?.total ?? 0),
    top: topRows.map(toEntry),
    viewer: viewerRow ? toEntry(viewerRow) : null,
  };
}
