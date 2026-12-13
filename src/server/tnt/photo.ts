/**
 * The member's own TNT photo, for Membresía only. Identity data:
 * - the bytes go from TNT straight to the signed-in member (GET /api/tnt/photo) and are
 *   never stored, cached publicly or logged;
 * - the member always comes from the session's own active link: no request carries a
 *   member id, so nobody can ask for someone else's photo;
 * - nothing here is ever given to friends, trainers, notifications or the coach.
 * Only the photo STATUS travels in the cached membership snapshot (membership.ts).
 */
import { photoInfoAt, type TntPhotoInfo, type TntPhotoStatus } from "@/domain/tntPhoto";
import { getTntGateway } from "./gateway";
import { getActiveLink } from "./links";
import { getMembership } from "./membership";
import { isTntError, type TntPhotoContentType } from "./port";

export type OwnPhotoResult =
  | { kind: "photo"; bytes: Uint8Array; contentType: TntPhotoContentType; etag: string | null }
  | { kind: "not_modified"; etag: string | null }
  /** TNT off, unlinked, unknown member, no photo, or a TNT without the route. */
  | { kind: "absent" }
  /** TNT cannot answer right now. */
  | { kind: "retry" };

/** The signed-in member's current TNT photo (never cached server-side). */
export async function getOwnMemberPhoto(userId: string, options: { ifNoneMatch?: string | null } = {}): Promise<OwnPhotoResult> {
  const gateway = getTntGateway();
  if (gateway.kind === "disabled") return { kind: "absent" };
  const link = await getActiveLink(userId);
  if (!link) return { kind: "absent" };
  try {
    const photo = await gateway.memberPhoto(link.tntMemberId, { ifNoneMatch: options.ifNoneMatch ?? null });
    if (photo.kind === "photo" || photo.kind === "not_modified") return photo;
    return { kind: "absent" };
  } catch (error) {
    if (isTntError(error, "unavailable") || isTntError(error, "rate_limited")) return { kind: "retry" };
    // not_found, disabled, unsupported, invalid (a body that is not a contract photo): nothing to show.
    return { kind: "absent" };
  }
}

/** Development-only previews of every status on the linked fake member (`/membresia?fotoDemo=`). */
const DEV_PHOTO_SCENARIOS: Record<string, TntPhotoStatus> = {
  vigente: "current",
  vencida: "expired",
  plazo: "grace",
  "sin-foto": "missing",
};

export function parseDevPhotoScenario(value: string | null | undefined): TntPhotoStatus | undefined {
  return value ? DEV_PHOTO_SCENARIOS[value] : undefined;
}

function devPhotoInfo(status: TntPhotoStatus, now: Date): TntPhotoInfo {
  const at = (days: number) => new Date(now.getTime() + days * 86_400_000).toISOString();
  switch (status) {
    case "current":
      return { status, expiresAt: at(120), graceUntil: null };
    case "expired":
      return { status, expiresAt: at(-15), graceUntil: null };
    case "grace":
      return { status, expiresAt: at(-5), graceUntil: at(20) };
    case "missing":
      return { status, expiresAt: null, graceUntil: null };
  }
}

/**
 * The member photo on the Membresía card: TNT's photo status for the signed-in member, or
 * null to hide the block (TNT off, unlinked, TNT unreachable with nothing cached, or a TNT
 * that does not report photos yet). `devScenario` only applies with the development fake.
 */
export async function getMemberPhotoCard(
  userId: string,
  options: { now?: Date; schedule?: (task: () => Promise<void>) => void; devScenario?: TntPhotoStatus } = {},
): Promise<TntPhotoInfo | null> {
  const view = await getMembership(userId, { now: options.now, schedule: options.schedule });
  if (view.state !== "ok" || !view.snapshot.photo) return null;
  const now = options.now ?? new Date();
  if (options.devScenario && getTntGateway().kind === "dev-fake") return devPhotoInfo(options.devScenario, now);
  // The snapshot may be stale: re-check its dates against now so an expiry never reads valid.
  return photoInfoAt(view.snapshot.photo, now);
}
