/**
 * App avatars: the picture other people see for a person. Pure, no DB.
 *
 * Resolution (the ONLY place it is decided): a custom avatar the person uploaded wins over
 * their Google photo (users.image), which wins over the letter fallback (Avatar renders it
 * when the resolved image is null). Never the TNT member photo: that one is identity data
 * only its owner sees on Perfil.
 */
import { sniffImageType, type ImageType } from "./imageType";

/** Largest upload accepted (a phone camera photo); the stored avatar is far smaller. */
export const AVATAR_UPLOAD_MAX_BYTES = 8 * 1024 * 1024;
/** Side of the stored square avatar, in pixels (smaller sources keep their size). */
export const AVATAR_SIDE = 512;
/** Uploads accepted, recognised by their bytes (never the declared type). */
export const AVATAR_UPLOAD_TYPES: readonly ImageType[] = ["image/jpeg", "image/png", "image/webp"];

export type AvatarUploadError = "empty" | "too_big" | "unsupported" | "unreadable" | "rate_limited";

/** Spanish messages for the person uploading. */
export const AVATAR_ERROR_MESSAGES: Record<AvatarUploadError, string> = {
  empty: "Elige una foto para tu perfil.",
  too_big: "La foto pesa más de 8 MB. Elige una más liviana.",
  unsupported: "Ese formato no es compatible. Usa una foto JPG, PNG o WebP.",
  unreadable: "No pudimos leer esa foto. Prueba con otra.",
  rate_limited: "Cambiaste tu foto muchas veces seguidas. Espera unos minutos.",
};

/** Checks size and real type (magic bytes) of an upload before decoding it. */
export function checkAvatarUpload(bytes: Uint8Array): { ok: true; type: ImageType } | { ok: false; error: AvatarUploadError } {
  if (bytes.byteLength === 0) return { ok: false, error: "empty" };
  if (bytes.byteLength > AVATAR_UPLOAD_MAX_BYTES) return { ok: false, error: "too_big" };
  const type = sniffImageType(bytes);
  if (!type || !AVATAR_UPLOAD_TYPES.includes(type)) return { ok: false, error: "unsupported" };
  return { ok: true, type };
}

/** Side of the square crop for a source of `width`×`height`: at most AVATAR_SIDE, never upscaled. */
export function avatarSideFor(width: number, height: number): number {
  return Math.max(1, Math.min(AVATAR_SIDE, Math.floor(Math.min(width, height))));
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isAvatarId = (value: string): boolean => UUID_RE.test(value);

/** URL of a custom avatar: the public id (never the user id) and the version that busts caches. */
export function avatarPath(publicId: string, version: number): string {
  return `/api/avatars/${publicId}?v=${version}`;
}

/** What a person query selects to resolve the displayed image (see server/users/avatars.ts). */
export interface AvatarSource {
  /** Google profile photo (users.image). */
  image: string | null;
  customAvatarId?: string | null;
  customAvatarVersion?: number | null;
}

/** The image to show for a person: custom avatar → Google photo → null (letter fallback). */
export function avatarUrlFor(source: AvatarSource): string | null {
  if (source.customAvatarId && isAvatarId(source.customAvatarId) && source.customAvatarVersion && source.customAvatarVersion > 0) {
    return avatarPath(source.customAvatarId, source.customAvatarVersion);
  }
  return source.image || null;
}
