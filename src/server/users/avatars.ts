/**
 * Custom app avatars (the picture friends see). Uploads are checked by their bytes, decoded
 * and re-encoded server-side with sharp into a square WebP of at most 512 px (centre crop),
 * which drops every bit of metadata (EXIF, GPS, ICC comments). Only the re-encoded image is
 * stored (user_avatars); the original upload is never kept or logged.
 *
 * Every person query selects `customAvatarColumns` next to users.image and resolves the shown
 * image with `avatarUrlFor` (domain/avatar.ts): custom → Google → letter.
 */
import { eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { getDb } from "@/db/client";
import { userAvatars, users } from "@/db/schema";
import { avatarPath, avatarSideFor, avatarUrlFor, checkAvatarUpload, isAvatarId, type AvatarUploadError } from "@/domain/avatar";
import { createRateLimiter } from "../rateLimit";

/** Correlated lookups (primary key) to select next to `users.image` in any query that has `users`. */
export const customAvatarColumns = {
  customAvatarId: sql<string | null>`(select ${userAvatars.publicId}::text from ${userAvatars} where ${userAvatars.userId} = ${users.id})`,
  customAvatarVersion: sql<number | null>`(select ${userAvatars.version} from ${userAvatars} where ${userAvatars.userId} = ${users.id})`,
};

/** The image to show for a row selected with `users.image` (as `image`) and `customAvatarColumns`. */
export const personImage = avatarUrlFor;

/**
 * The shown image of one person (for the signed-in user). It runs on every request (the
 * session user), so a failing avatar lookup falls back to the Google photo instead of
 * breaking every page.
 */
export async function displayImageOf(userId: string, googleImage: string | null): Promise<string | null> {
  const avatar = await getCustomAvatar(userId).catch(() => null);
  return avatarUrlFor({ image: googleImage, customAvatarId: avatar?.publicId, customAvatarVersion: avatar?.version });
}

export async function getCustomAvatar(userId: string): Promise<{ publicId: string; version: number } | null> {
  const [row] = await getDb()
    .select({ publicId: userAvatars.publicId, version: userAvatars.version })
    .from(userAvatars)
    .where(eq(userAvatars.userId, userId))
    .limit(1);
  return row ?? null;
}

/** For Perfil's editor: whether a custom avatar and a Google photo exist. */
export async function getAvatarState(userId: string): Promise<{ hasCustom: boolean; hasGooglePhoto: boolean }> {
  const [row] = await getDb()
    .select({ image: users.image, ...customAvatarColumns })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return { hasCustom: !!row?.customAvatarId, hasGooglePhoto: !!row?.image };
}

export class AvatarUploadRejected extends Error {
  constructor(readonly code: AvatarUploadError) {
    super(`avatar upload rejected: ${code}`);
    this.name = "AvatarUploadRejected";
  }
}

/** At most this many avatar changes per person and window (each one re-encodes an image). */
export const avatarUploadLimiter = createRateLimiter({ limit: 10, windowMs: 15 * 60_000 });

/** Decoder guard: refuse absurd pixel counts (decompression bombs) before allocating them. */
const MAX_INPUT_PIXELS = 50_000_000;
const SHARP_FORMATS = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" } as const;

/** Re-encodes an upload: auto-oriented, centre-cropped square ≤ 512 px WebP, no metadata. */
export async function encodeAvatar(upload: Uint8Array): Promise<{ bytes: Buffer; size: number }> {
  const check = checkAvatarUpload(upload);
  if (!check.ok) throw new AvatarUploadRejected(check.error);
  const input = Buffer.from(upload.buffer, upload.byteOffset, upload.byteLength);
  try {
    const options = { failOn: "error", limitInputPixels: MAX_INPUT_PIXELS, animated: false } as const;
    const meta = await sharp(input, options).metadata();
    // The decoder must agree with the magic bytes (a polyglot file is refused).
    if (meta.format !== SHARP_FORMATS[check.type] || !meta.width || !meta.height) throw new AvatarUploadRejected("unsupported");
    // EXIF orientations 5–8 swap width and height once applied.
    const swap = (meta.orientation ?? 1) >= 5;
    const side = avatarSideFor(swap ? meta.height : meta.width, swap ? meta.width : meta.height);
    // sharp writes no metadata unless asked (no keepMetadata / withMetadata): EXIF and GPS are gone.
    const { data, info } = await sharp(input, options)
      .rotate()
      .resize(side, side, { fit: "cover", position: "centre" })
      .webp({ quality: 82, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    return { bytes: data, size: info.width };
  } catch (error) {
    if (error instanceof AvatarUploadRejected) throw error;
    throw new AvatarUploadRejected("unreadable");
  }
}

/** Saves (or replaces) the person's custom avatar and returns its new URL. */
export async function saveAvatar(userId: string, upload: Uint8Array, now: Date = new Date()): Promise<{ url: string }> {
  if (!avatarUploadLimiter.hit(userId, now.getTime())) throw new AvatarUploadRejected("rate_limited");
  const { bytes, size } = await encodeAvatar(upload);
  const values = { bytes, byteSize: bytes.byteLength, size, contentType: "image/webp", updatedAt: now };
  const [row] = await getDb()
    .insert(userAvatars)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: userAvatars.userId, set: { ...values, version: sql`${userAvatars.version} + 1` } })
    .returning({ publicId: userAvatars.publicId, version: userAvatars.version });
  if (!row) throw new Error("avatar upsert returned no row");
  return { url: avatarPath(row.publicId, row.version) };
}

/** Removes the custom avatar (the Google photo or the letter shows again). True when there was one. */
export async function removeAvatar(userId: string): Promise<boolean> {
  const deleted = await getDb().delete(userAvatars).where(eq(userAvatars.userId, userId)).returning({ userId: userAvatars.userId });
  return deleted.length > 0;
}

/** The stored image behind an avatar URL, or null. */
export async function readAvatar(publicId: string): Promise<{ bytes: Buffer; version: number } | null> {
  if (!isAvatarId(publicId)) return null;
  const [row] = await getDb()
    .select({ bytes: userAvatars.bytes, version: userAvatars.version })
    .from(userAvatars)
    .where(eq(userAvatars.publicId, publicId))
    .limit(1);
  return row ?? null;
}
