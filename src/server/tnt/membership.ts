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
import { and, eq, isNull, ne } from "drizzle-orm";
import { getDb } from "@/db/client";
import { tntMemberLinks, tntMembershipCache } from "@/db/schema";
import { parseBlockReason, type MembershipCheck, type MembershipVerdict } from "@/domain/membershipGate";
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

async function saveSnapshot(userId: string, tntMemberId: string, summary: TntMemberSummary, now: Date): Promise<void> {
  const values = { tntMemberId, summary: toSnapshot(summary), fetchedAt: now, lastErrorAt: null };
  const db = getDb();
  await db
    .insert(tntMembershipCache)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: tntMembershipCache.userId, set: values });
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

async function markRefreshFailed(userId: string, now: Date): Promise<void> {
  await getDb().update(tntMembershipCache).set({ lastErrorAt: now }).where(eq(tntMembershipCache.userId, userId));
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
    if (options.schedule) {
      options.schedule(async () => {
        await fetchSummary(userId, link.tntMemberId, new Date()).catch(() => undefined);
      });
      return cachedView(cache, failedLast);
    }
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
 * The membership check of the access gate for a linked member: the cached verdict
 * while fresh (MEMBERSHIP_TTL_MINUTES), otherwise TNT is asked inline. When TNT cannot
 * answer, the last verdict is returned as `lastKnown` (the grace rule is in the domain).
 */
export async function checkMembershipForGate(userId: string, tntMemberId: string, now: Date = new Date()): Promise<GateMembership> {
  const [cache] = await getDb()
    .select()
    .from(tntMembershipCache)
    .where(and(eq(tntMembershipCache.userId, userId), eq(tntMembershipCache.tntMemberId, tntMemberId)))
    .limit(1);
  const cachedVerdict = cache ? verdictOf(cache.summary, cache.fetchedAt) : null;
  if (cache && cachedVerdict && isSnapshotFresh(cache.fetchedAt, now, MEMBERSHIP_TTL_MINUTES)) {
    return { check: { kind: "verified", verdict: cachedVerdict }, snapshot: cache.summary };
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
