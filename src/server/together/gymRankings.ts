/**
 * Sede ("Tu sede") and global rankings of the "Tabla de posiciones": TNT-linked members ranked
 * by gym-visit days in the current calendar month (rules in domain/gymRankings.ts).
 *
 * Who takes part: everyone with an ACTIVE TNT link, except members whose cached membership TNT
 * reports as not current (like the username search), whoever set their activity to "nobody"
 * or turned off "Aparecer en rankings de sede y global" (domain/privacy.ts
 * appearsInGymRankings, mirrored in SQL below), and anyone with a block between them and the
 * viewer. "Tu sede" keeps the members whose home branch is in the viewer's DISTRICT (the owner
 * divides sedes by district, so two branches of one district are one sede) or, when TNT gives
 * no district, is the viewer's very branch (tnt_membership_cache.home_gym_id / _district, copied
 * from the TNT snapshot on every refresh).
 *
 * Everything is aggregated in SQL and bounded to the month: one query for the top
 * GYM_RANKING_TOP rows (rank() over every participant, then LIMIT) and one for the viewer's
 * own row, so no member list is ever loaded into memory.
 *
 * Freshness: each member's visits are only as fresh as their last TNT sync (it runs when THEY
 * open the app, src/server/attendance), so someone who has not opened it lately may show
 * fewer visits than they made.
 *
 * Privacy of the payload: people who are not the viewer's friends carry only a masked name
 * ("Javier M."), their avatar and, in the global ranking, their branch district; never a
 * username, profile link, user id, member code, QR, DNI, TNT photo or email.
 */
import { and, eq, isNull, sql, type SQL } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { tntMemberLinks, tntMembershipCache, userPrivacy, users } from "@/db/schema";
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
import { listFriendIds, noBlockBetween } from "../social/access";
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
      /** False when the viewer's privacy keeps them out of these rankings. */
      listed: boolean;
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
      /** The viewer's row (null when their privacy keeps them out). */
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
      activityVisibility: userPrivacy.activityVisibility,
      showInGymRankings: userPrivacy.showInGymRankings,
    })
    .from(tntMemberLinks)
    .leftJoin(
      tntMembershipCache,
      and(eq(tntMembershipCache.userId, tntMemberLinks.userId), eq(tntMembershipCache.tntMemberId, tntMemberLinks.tntMemberId)),
    )
    .leftJoin(userPrivacy, eq(userPrivacy.userId, tntMemberLinks.userId))
    .where(and(eq(tntMemberLinks.userId, viewerId), isNull(tntMemberLinks.revokedAt)))
    .limit(1);
  if (!row) return { tnt: "unlinked" };
  const label = branchLabel({ district: row.homeGymDistrict, name: row.homeGymName });
  const activityVisibility: ActivityVisibility = (ACTIVITY_VISIBILITY as readonly string[]).includes(row.activityVisibility ?? "")
    ? row.activityVisibility!
    : DEFAULT_PRIVACY.activityVisibility;
  return {
    tnt: "linked",
    branch: row.homeGymId && label ? { id: row.homeGymId, district: row.homeGymDistrict, label } : null,
    listed: appearsInGymRankings({ activityVisibility, showInGymRankings: row.showInGymRankings ?? DEFAULT_PRIVACY.showInGymRankings }),
  };
}

/**
 * `with eligible, ranked`: the participants (see the module comment), each with their visit
 * days (`score`) and on-time trained days (`trained`) in `month`, the competition rank and
 * the number of participants (`total`). `branch` keeps one sede ("Tu sede"): its district
 * (case-insensitive), or the branch itself without a district.
 */
function rankedCte(viewerId: string, month: RankingMonth, branch: Pick<GymBranch, "id" | "district"> | null): SQL {
  const sameSede = !branch
    ? sql``
    : branch.district
      ? sql`and (${tntMembershipCache.homeGymId} = ${branch.id} or lower(${tntMembershipCache.homeGymDistrict}) = lower(${branch.district}))`
      : sql`and ${tntMembershipCache.homeGymId} = ${branch.id}`;
  const eligible = sql`select ${tntMemberLinks.userId} as user_id
    from ${tntMemberLinks}
    left join ${tntMembershipCache}
      on ${tntMembershipCache.userId} = ${tntMemberLinks.userId} and ${tntMembershipCache.tntMemberId} = ${tntMemberLinks.tntMemberId}
    left join ${userPrivacy} on ${userPrivacy.userId} = ${tntMemberLinks.userId}
    where ${tntMemberLinks.revokedAt} is null
      and coalesce(${tntMembershipCache.summary} -> 'membership' ->> 'isCurrent', 'true') <> 'false'
      and coalesce(${userPrivacy.activityVisibility}, 'friends') <> 'nobody'
      and coalesce(${userPrivacy.showInGymRankings}, true)
      and ${noBlockBetween(tntMemberLinks.userId, viewerId)}
      ${sameSede}`;
  const ids = sql`select user_id from eligible`;
  return sql`with eligible as (${eligible}),
    visits as (${visitDaysByUserSql(ids, month.start, month.end)}),
    trained as (${onTimeTrainedDaysByUserSql(ids, month.start, month.end)}),
    ranked as (
      select e.user_id,
        coalesce(v.days, 0) as score,
        coalesce(t.days, 0) as trained,
        (rank() over (order by coalesce(v.days, 0) desc, coalesce(t.days, 0) desc))::int as rank,
        (count(*) over ())::int as total
      from eligible e
      left join visits v on v.user_id = e.user_id
      left join trained t on t.user_id = e.user_id
    )`;
}

interface RankedRow extends Record<string, unknown> {
  user_id: string;
  score: number;
  rank: number;
  total: number;
  name: string | null;
  username: string | null;
  image: string | null;
  custom_avatar_id: string | null;
  custom_avatar_version: number | null;
  home_gym_district: string | null;
  home_gym_name: string | null;
}

/** Ranked rows joined with the person and their branch; `where` and `limit` pick which. */
function rankedRowsSql(cte: SQL, where: SQL, limit: number): SQL {
  return sql`${cte}
    select r.user_id, r.score, r.rank, r.total,
      ${users.name} as name, ${users.username} as username, ${users.image} as image,
      ${customAvatarColumns.customAvatarId} as custom_avatar_id,
      ${customAvatarColumns.customAvatarVersion} as custom_avatar_version,
      ${tntMembershipCache.homeGymDistrict} as home_gym_district,
      ${tntMembershipCache.homeGymName} as home_gym_name
    from ranked r
    join ${users} on ${users.id} = r.user_id
    left join ${tntMembershipCache} on ${tntMembershipCache.userId} = r.user_id
    where ${where}
    order by r.rank, lower(coalesce(${users.username}, '')), r.user_id
    limit ${limit}`;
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
  const rows = await db.execute<{ rank: number; score: number; total: number }>(
    sql`${rankedCte(viewerId, month, branch)} select rank, score, total from ranked where user_id = ${viewerId}`,
  );
  const row = rows[0];
  if (!row) return null;
  return { rank: Number(row.rank), score: Number(row.score), participants: Number(row.total), branch: scope === "sede" ? (access.branch?.label ?? null) : null };
}

/**
 * The sede or global ranking of the month of `date` for the viewer: the top
 * GYM_RANKING_TOP rows and the viewer's own row (even far below the top).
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
  const cte = rankedCte(viewerId, month, scope === "sede" ? standing.branch : null);
  const [top, mine, friendIds] = await Promise.all([
    db.execute<RankedRow>(rankedRowsSql(cte, sql`true`, GYM_RANKING_TOP)),
    standing.listed ? db.execute<RankedRow>(rankedRowsSql(cte, sql`r.user_id = ${viewerId}`, 1)) : Promise.resolve([] as RankedRow[]),
    listFriendIds(viewerId, db),
  ]);
  const friends = new Set(friendIds);
  const toEntry = (r: RankedRow): GymRankingEntry => {
    const self = r.user_id === viewerId;
    const friend = !self && friends.has(r.user_id);
    const known = self || friend;
    const username = r.username ?? "";
    return {
      rank: Number(r.rank),
      count: Number(r.score),
      self,
      friend,
      name: known ? r.name?.trim() || `@${username}` : maskedName(r.name),
      username: known ? username : null,
      image: personImage({ image: r.image, customAvatarId: r.custom_avatar_id, customAvatarVersion: r.custom_avatar_version }),
      district: scope === "global" ? branchLabel({ district: r.home_gym_district, name: r.home_gym_name }) : null,
    };
  };
  const topRows = [...top];
  const viewerRow = mine[0] ?? null;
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
