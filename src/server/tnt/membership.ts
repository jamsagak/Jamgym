/**
 * Membership screen (/membresia) and access QR (/acceso) data.
 *
 * Membership: stale-while-revalidate over tnt_membership_cache (TTL 12 min). A fresh
 * cache is served as is; a stale one is served at once and refreshed in the background
 * (`schedule`, e.g. Next's `after`), or inline when no scheduler is given; with no
 * cache TNT is asked inline. When TNT is down the cached data is shown with a clear
 * label. The status always comes from TNT: the app never decides validity.
 *
 * Access QR: TNT is asked on every online open (never served from the server cache),
 * so an unlinked or deleted member loses the QR at once. The payload is returned to
 * the page only: it is never stored server-side, logged, or given to the coach,
 * friends or notifications.
 */
import { and, eq, isNull, lte, ne } from "drizzle-orm";
import { after } from "next/server";
import { getDb } from "@/db/client";
import { tntMemberLinks, tntMembershipCache } from "@/db/schema";
import { membershipCacheUse, parseBlockReason, type MembershipCheck, type MembershipVerdict } from "@/domain/membershipGate";
import { isSnapshotFresh, membershipStatusLabel, type StatusTone, type TntMembershipSnapshot } from "@/domain/tntMembership";
import { getTntGateway } from "./gateway";
import { getActiveLink } from "./links";
import { isTntError, type TntMemberSummary } from "./port";

export const MEMBERSHIP_TTL_MINUTES = 12;

export type MembershipView =
  | { state: "disabled" }
  | { state: "unlinked" }
  /** TNT no longer knows this member. */
  | { state: "not_found" }
  /** TNT is down and nothing is cached yet. */
  | { state: "unavailable" }
  | {
      state: "ok";
      snapshot: TntMembershipSnapshot;
      fetchedAt: Date;
      /** Older than the TTL (a refresh was attempted or scheduled). */
      stale: boolean;
      /** The last refresh failed: the data shown may be out of date. */
      tntUnavailable: boolean;
    };

/** The summary without the access block (the only part the server caches). */
export function toSnapshot(summary: TntMemberSummary): TntMembershipSnapshot {
  const snapshot: TntMembershipSnapshot = { member: summary.member, homeGym: summary.homeGym, membership: summary.membership, freeze: summary.freeze };
  // The photo STATUS only (never the photo): kept so Perfil can show it to the member.
  if (summary.photo !== undefined) snapshot.photo = summary.photo;
  return snapshot;
}

/**
 * The home branch columns of the cache row (the gym rankings group members by them in SQL),
 * kept in step with the snapshot's `homeGym`. A blank district is stored as NULL.
 */
export function homeGymColumns(homeGym: TntMembershipSnapshot["homeGym"]): {
  homeGymId: string | null;
  homeGymName: string | null;
  homeGymDistrict: string | null;
} {
  if (!homeGym?.id) return { homeGymId: null, homeGymName: null, homeGymDistrict: null };
  return { homeGymId: homeGym.id, homeGymName: homeGym.name, homeGymDistrict: homeGym.district?.trim() || null };
}

/**
 * Stores TNT's answer as the member's cached snapshot. `now` is when the TNT call started.
 * The write is monotonic: it never replaces a snapshot fetched after `now`, so a slow call
 * (e.g. a background refresh still waiting on TNT) that lands late cannot overwrite a newer
 * answer, such as a forced re-check that found the membership no longer current.
 */
async function saveSnapshot(userId: string, tntMemberId: string, summary: TntMemberSummary, now: Date): Promise<void> {
  const values = { tntMemberId, summary: toSnapshot(summary), fetchedAt: now, lastErrorAt: null, ...homeGymColumns(summary.homeGym) };
  const db = getDb();
  await db
    .insert(tntMembershipCache)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: tntMembershipCache.userId, set: values, setWhere: lte(tntMembershipCache.fetchedAt, now) });
  // A link made with a short code ("7") keeps TNT's canonical code ("007") from then on.
  await db
    .update(tntMemberLinks)
    .set({ memberCode: summary.member.code })
    .where(
      and(
        eq(tntMemberLinks.userId, userId),
        eq(tntMemberLinks.tntMemberId, tntMemberId),
        isNull(tntMemberLinks.revokedAt),
        ne(tntMemberLinks.memberCode, summary.member.code),
      ),
    );
}

/** Records a failed refresh, unless a newer snapshot (fetched after `now`) landed meanwhile. */
async function markRefreshFailed(userId: string, now: Date): Promise<void> {
  await getDb()
    .update(tntMembershipCache)
    .set({ lastErrorAt: now })
    .where(and(eq(tntMembershipCache.userId, userId), lte(tntMembershipCache.fetchedAt, now)));
}

/** Asks TNT for the member summary, updates the cache, and returns the full summary (with access). */
async function fetchSummary(userId: string, tntMemberId: string, now: Date): Promise<TntMemberSummary> {
  try {
    const summary = await getTntGateway().getMemberSummary(tntMemberId);
    await saveSnapshot(userId, tntMemberId, summary, now);
    return summary;
  } catch (error) {
    if (isTntError(error, "not_found")) {
      await getDb().delete(tntMembershipCache).where(eq(tntMembershipCache.userId, userId));
    } else {
      await markRefreshFailed(userId, now);
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Background refresh (one in flight per member)
// ---------------------------------------------------------------------------

/** Runs `task` after the response (Next's `after`). Throws when it cannot (outside a request scope). */
export type BackgroundScheduler = (task: () => Promise<void>) => void;

const afterResponse: BackgroundScheduler = (task) => after(task);

/**
 * A scheduled or running refresh holds its member's slot this long at most, so a task
 * that never runs (or hangs past the TNT timeout) cannot block refreshes for good.
 */
export const MEMBERSHIP_REFRESH_LOCK_MS = 30_000;

/** userId → the lock of the refresh scheduled or running for that member (this process). */
const refreshLocks = new Map<string, { until: number }>();

/** Tests only. */
export function resetMembershipRefreshesForTests(): void {
  refreshLocks.clear();
}

/**
 * Refreshes the member's cached summary in the background, at most one refresh per member
 * at a time, skipped when the cache was refreshed after `staleFetchedAt` meanwhile. True
 * when a refresh is scheduled or already in flight; false when `schedule` is unavailable
 * (the caller then asks TNT inline). The task never throws, and it logs
 * only the error kind (never the member, their code, DNI or QR).
 */
function refreshInBackground(userId: string, tntMemberId: string, staleFetchedAt: Date, schedule: BackgroundScheduler): boolean {
  const nowMs = Date.now();
  const held = refreshLocks.get(userId);
  if (held && held.until > nowMs) return true;
  const lock = { until: nowMs + MEMBERSHIP_REFRESH_LOCK_MS };
  refreshLocks.set(userId, lock);
  const release = () => {
    if (refreshLocks.get(userId) === lock) refreshLocks.delete(userId);
  };
  try {
    schedule(async () => {
      try {
        // Skipped when something else refreshed it meanwhile (e.g. the "Ya pagué" re-check).
        // A refresh that lands after it does is still safe: saveSnapshot never replaces a newer snapshot.
        const [cache] = await getDb()
          .select({ fetchedAt: tntMembershipCache.fetchedAt })
          .from(tntMembershipCache)
          .where(and(eq(tntMembershipCache.userId, userId), eq(tntMembershipCache.tntMemberId, tntMemberId)))
          .limit(1);
        if (cache && cache.fetchedAt.getTime() > staleFetchedAt.getTime()) return;
        // fetchSummary records the failure (lastErrorAt) or drops the cache of a member TNT no longer knows.
        await fetchSummary(userId, tntMemberId, new Date());
      } catch (error) {
        if (!isTntError(error) || error.kind === "invalid") {
          console.warn("[tnt] background membership refresh failed:", isTntError(error) ? error.kind : "error");
        }
      } finally {
        release();
      }
    });
    return true;
  } catch {
    release();
    return false;
  }
}

/** Refreshes the cached membership now (the "Actualizar" button). */
export async function refreshMembership(userId: string, now: Date = new Date()): Promise<MembershipView> {
  return getMembership(userId, { now, force: true });
}

export async function getMembership(
  userId: string,
  options: { now?: Date; schedule?: (task: () => Promise<void>) => void; force?: boolean } = {},
): Promise<MembershipView> {
  const now = options.now ?? new Date();
  if (getTntGateway().kind === "disabled") return { state: "disabled" };
  const link = await getActiveLink(userId);
  if (!link) return { state: "unlinked" };

  const db = getDb();
  const [cache] = await db
    .select()
    .from(tntMembershipCache)
    .where(and(eq(tntMembershipCache.userId, userId), eq(tntMembershipCache.tntMemberId, link.tntMemberId)))
    .limit(1);
  const cachedView = (row: NonNullable<typeof cache>, tntUnavailable: boolean): MembershipView => ({
    state: "ok",
    snapshot: row.summary,
    fetchedAt: row.fetchedAt,
    stale: !isSnapshotFresh(row.fetchedAt, now, MEMBERSHIP_TTL_MINUTES),
    tntUnavailable,
  });

  if (cache && !options.force) {
    const failedLast = !!cache.lastErrorAt && cache.lastErrorAt > cache.fetchedAt;
    if (isSnapshotFresh(cache.fetchedAt, now, MEMBERSHIP_TTL_MINUTES)) return cachedView(cache, failedLast);
    // Shares the access gate's per-member refresh, so a page never asks TNT twice for the same member.
    if (options.schedule && refreshInBackground(userId, link.tntMemberId, cache.fetchedAt, options.schedule)) return cachedView(cache, failedLast);
  }

  try {
    const summary = await fetchSummary(userId, link.tntMemberId, now);
    return { state: "ok", snapshot: toSnapshot(summary), fetchedAt: now, stale: false, tntUnavailable: false };
  } catch (error) {
    if (isTntError(error, "not_found")) return { state: "not_found" };
    if (isTntError(error, "disabled")) return { state: "disabled" };
    return cache ? cachedView(cache, true) : { state: "unavailable" };
  }
}

// ---------------------------------------------------------------------------
// Access gate (TNT's isCurrent / blockReason)
// ---------------------------------------------------------------------------

/** TNT's access verdict stored in a snapshot; null for caches written before the contract had it. */
export function verdictOf(snapshot: TntMembershipSnapshot, verifiedAt: Date): MembershipVerdict | null {
  const { isCurrent, blockReason } = snapshot.membership;
  if (typeof isCurrent !== "boolean") return null;
  return { isCurrent, blockReason: parseBlockReason(blockReason), verifiedAt };
}

export interface GateMembership {
  check: MembershipCheck;
  /** The last summary TNT gave (fresh or cached), for the blocking screen. */
  snapshot: TntMembershipSnapshot | null;
}

/**
 * The membership check of the access gate for a linked member (membershipCacheUse):
 * - the cached verdict while fresh (MEMBERSHIP_TTL_MINUTES);
 * - stale but current and within the grace window: the cached verdict at once, and TNT
 *   is asked in the background (`schedule`, Next's `after` by default; one refresh per
 *   member at a time) so the next request decides on its answer;
 * - otherwise (no verdict, blocked, beyond grace, or no background scheduling available)
 *   TNT is asked inline.
 * When TNT cannot answer inline, the last verdict is returned as `lastKnown` (the grace
 * rule is in the domain).
 */
export async function checkMembershipForGate(
  userId: string,
  tntMemberId: string,
  now: Date = new Date(),
  options: { schedule?: BackgroundScheduler } = {},
): Promise<GateMembership> {
  const [cache] = await getDb()
    .select()
    .from(tntMembershipCache)
    .where(and(eq(tntMembershipCache.userId, userId), eq(tntMembershipCache.tntMemberId, tntMemberId)))
    .limit(1);
  const cachedVerdict = cache ? verdictOf(cache.summary, cache.fetchedAt) : null;
  if (cache && cachedVerdict) {
    const use = membershipCacheUse(cachedVerdict, now, MEMBERSHIP_TTL_MINUTES);
    const fromCache: GateMembership = { check: { kind: "verified", verdict: cachedVerdict }, snapshot: cache.summary };
    if (use === "fresh") return fromCache;
    if (use === "revalidate" && refreshInBackground(userId, tntMemberId, cache.fetchedAt, options.schedule ?? afterResponse)) return fromCache;
  }
  try {
    const summary = await fetchSummary(userId, tntMemberId, now);
    const snapshot = toSnapshot(summary);
    const verdict = verdictOf(snapshot, now);
    // The schema requires isCurrent, so this only guards against a future shape change.
    if (!verdict) return { check: { kind: "unreachable", lastKnown: null }, snapshot };
    return { check: { kind: "verified", verdict }, snapshot };
  } catch (error) {
    if (isTntError(error, "not_found")) return { check: { kind: "not_found" }, snapshot: null };
    return { check: { kind: "unreachable", lastKnown: cachedVerdict }, snapshot: cache?.summary ?? null };
  }
}

// ---------------------------------------------------------------------------
// Access QR
// ---------------------------------------------------------------------------

export type AccessPass =
  | { state: "disabled" }
  | { state: "unlinked" }
  | { state: "not_found" }
  /** TNT is down: the device may show its own offline copy. Last known status for information. */
  | { state: "unavailable"; lastKnownStatus: { label: string; tone: StatusTone } | null }
  | {
      state: "ok";
      userId: string;
      qrPayload: string;
      memberCode: string;
      memberName: string;
      status: { label: string; tone: StatusTone };
      homeGymName: string | null;
    };

/** Fresh access QR data from TNT (asked on every online open). */
export async function getAccessPass(userId: string, now: Date = new Date()): Promise<AccessPass> {
  if (getTntGateway().kind === "disabled") return { state: "disabled" };
  const link = await getActiveLink(userId);
  if (!link) return { state: "unlinked" };
  try {
    const summary = await fetchSummary(userId, link.tntMemberId, now);
    const status = summary.membership.current?.status ?? summary.member.status;
    return {
      state: "ok",
      userId,
      qrPayload: summary.access.qrPayload,
      memberCode: summary.member.code,
      memberName: summary.member.displayName,
      status: membershipStatusLabel(status),
      homeGymName: summary.homeGym?.name ?? null,
    };
  } catch (error) {
    if (isTntError(error, "not_found")) return { state: "not_found" };
    if (isTntError(error, "disabled")) return { state: "disabled" };
    const [cache] = await getDb().select().from(tntMembershipCache).where(eq(tntMembershipCache.userId, userId)).limit(1);
    const status = cache ? (cache.summary.membership.current?.status ?? cache.summary.member.status) : null;
    return { state: "unavailable", lastKnownStatus: status ? membershipStatusLabel(status) : null };
  }
}
