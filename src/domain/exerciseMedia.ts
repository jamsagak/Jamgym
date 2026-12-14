/**
 * Exercise demos: what each exercise shows (an admin's uploaded photo, GIF or video, else the
 * free-exercise-db illustrations, else the placeholder), which uploads are accepted (by their
 * bytes, never the declared type) and the byte ranges the media route serves. Pure TypeScript.
 *
 * Resolution (the ONLY place it is decided): a custom demo wins over the guide images. The
 * thumbnail is the custom image or GIF, the cover (poster) of a custom video, else the first
 * guide illustration, else null (ExerciseThumb draws the placeholder). Thumbnails never load a
 * video.
 */
import { GUIDE_IMAGE_BASE_URL, GUIDE_IMAGE_PATH_RE, guideImageUrl } from "./exerciseGuide";
import { sniffImageType } from "./imageType";

export const MEDIA_KINDS = ["image", "gif", "video"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

/** Uploads recognised by their magic bytes. Images are re-encoded to WebP; GIFs and videos are kept. */
export type MediaUploadType =
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | "image/gif"
  | "video/mp4"
  | "video/quicktime"
  | "video/webm";

/** Largest photo or GIF accepted. */
export const MEDIA_IMAGE_MAX_BYTES = 15 * 1024 * 1024;
/** Largest video accepted. */
export const MEDIA_VIDEO_MAX_BYTES = 100 * 1024 * 1024;
/** Largest side of a stored (re-encoded) photo. */
export const MEDIA_IMAGE_MAX_SIDE = 1600;
/** Largest side of a GIF (kept as uploaded, so every phone decodes it as is). */
export const MEDIA_GIF_MAX_SIDE = 2048;
/** Most pixels a GIF may decode to across all its frames (a small file can expand to gigabytes). */
export const MEDIA_GIF_MAX_TOTAL_PIXELS = 300_000_000;

/** True when a GIF of these dimensions and frame count is small enough to send to phones. */
export const gifWithinLimits = (width: number, frameHeight: number, frames: number): boolean =>
  width > 0 &&
  frameHeight > 0 &&
  width <= MEDIA_GIF_MAX_SIDE &&
  frameHeight <= MEDIA_GIF_MAX_SIDE &&
  width * frameHeight * Math.max(1, frames) <= MEDIA_GIF_MAX_TOTAL_PIXELS;

/** What the admin's file picker accepts (the server checks the bytes again). */
export const MEDIA_ACCEPT = "image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime";
/** Covers of a video: photos and GIFs only. */
export const MEDIA_POSTER_ACCEPT = "image/jpeg,image/png,image/webp,image/gif";

export type MediaUploadError =
  | "empty"
  | "too_big"
  | "gif_too_large"
  | "unsupported"
  | "poster_unsupported"
  | "unreadable"
  | "rate_limited"
  | "storage_disabled"
  | "forbidden"
  | "cross_origin";

/** Spanish messages for the admin uploading. */
export const MEDIA_ERROR_MESSAGES: Record<MediaUploadError, string> = {
  empty: "Elige un archivo para subir.",
  too_big: "El archivo pesa demasiado: hasta 15 MB para fotos y GIF, y hasta 100 MB para videos.",
  gif_too_large: "Ese GIF es demasiado grande (más de 2048 px de lado o demasiados cuadros). Achícalo o súbelo como video.",
  unsupported: "Ese formato no es compatible. Usa una foto (JPG, PNG o WebP), un GIF o un video (MP4, WebM o MOV).",
  poster_unsupported: "La portada tiene que ser una foto (JPG, PNG o WebP) o un GIF.",
  unreadable: "No pudimos leer ese archivo. Prueba con otro.",
  rate_limited: "Subiste muchos archivos seguidos. Espera unos minutos.",
  storage_disabled: "Para subir archivos falta configurar el disco de medios.",
  forbidden: "Solo un administrador puede subir archivos.",
  cross_origin: "No pudimos verificar la subida. Recarga la página e inténtalo de nuevo.",
};

export const mediaKindOf = (type: MediaUploadType): MediaKind =>
  type === "image/gif" ? "gif" : type.startsWith("video/") ? "video" : "image";

export const maxBytesFor = (type: MediaUploadType): number => (mediaKindOf(type) === "video" ? MEDIA_VIDEO_MAX_BYTES : MEDIA_IMAGE_MAX_BYTES);

/** File extension of what is stored for an upload of `type` (photos are stored as WebP). */
export function storedExtension(type: MediaUploadType): "webp" | "gif" | "mp4" | "mov" | "webm" {
  switch (type) {
    case "image/gif":
      return "gif";
    case "video/mp4":
      return "mp4";
    case "video/quicktime":
      return "mov";
    case "video/webm":
      return "webm";
    default:
      return "webp";
  }
}

/** Bytes needed to recognise any accepted type. */
export const SNIFF_BYTES = 32;

/** ISO base media brands (ftyp) accepted as MP4. "qt  " is QuickTime (MOV). */
const MP4_BRANDS = new Set(["isom", "iso2", "iso4", "iso5", "iso6", "mp41", "mp42", "avc1", "M4V ", "M4VP", "dash", "mmp4", "MSNV", "f4v "]);

/** The real type of an upload from its first bytes, or null. Never trusts a declared type. */
export function sniffMediaType(bytes: Uint8Array): MediaUploadType | null {
  const image = sniffImageType(bytes);
  if (image) return image;
  const ascii = (from: number, to: number) => (bytes.length >= to ? String.fromCharCode(...bytes.subarray(from, to)) : "");
  if (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a") return "image/gif";
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return "video/webm";
  if (ascii(4, 8) === "ftyp") {
    const brand = ascii(8, 12);
    if (brand === "qt  ") return "video/quicktime";
    if (MP4_BRANDS.has(brand)) return "video/mp4";
  }
  return null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isMediaId = (value: string): boolean => UUID_RE.test(value);

/** Public URL of an uploaded demo. */
export function mediaUrl(id: string): string {
  if (!isMediaId(id)) throw new Error(`Invalid media id: ${id}`);
  return `/api/media/${id.toLowerCase()}`;
}

const MEDIA_URL_RE = /^\/api\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What an exercise query selects to resolve its demo (server/exercises/media.ts exerciseMediaColumns). */
export interface ExerciseMediaFields {
  guideImages: readonly string[] | null;
  mediaId?: string | null;
  /** Kind of `mediaId` (NULL when there is none, or it was deleted). */
  mediaKind?: MediaKind | null;
  posterMediaId?: string | null;
}

/** What the detail page and the workout player show. */
export type ExerciseDisplayMedia =
  | { source: "custom"; kind: "image" | "gif"; url: string }
  | { source: "custom"; kind: "video"; url: string; posterUrl: string | null }
  /** free-exercise-db illustrations (start / end), as URLs: show the dataset credit. */
  | { source: "guide"; images: string[] }
  | { source: "none" };

/** The demo to show for an exercise: custom media → guide illustrations → nothing. */
export function resolveExerciseMedia(fields: ExerciseMediaFields): ExerciseDisplayMedia {
  if (fields.mediaId && fields.mediaKind && isMediaId(fields.mediaId)) {
    const url = mediaUrl(fields.mediaId);
    if (fields.mediaKind === "video") {
      const posterUrl = fields.posterMediaId && isMediaId(fields.posterMediaId) ? mediaUrl(fields.posterMediaId) : null;
      return { source: "custom", kind: "video", url, posterUrl };
    }
    return { source: "custom", kind: fields.mediaKind, url };
  }
  const images = (fields.guideImages ?? []).filter((path) => GUIDE_IMAGE_PATH_RE.test(path)).slice(0, 2);
  return images.length ? { source: "guide", images: images.map(guideImageUrl) } : { source: "none" };
}

/**
 * The list thumbnail URL: a custom image or GIF, the cover of a custom video (a video without
 * cover falls back to the guide illustration), the first guide illustration, or null.
 */
export function exerciseThumbnail(fields: ExerciseMediaFields): string | null {
  const media = resolveExerciseMedia(fields);
  if (media.source === "custom") {
    if (media.kind !== "video") return media.url;
    if (media.posterUrl) return media.posterUrl;
    const guide = (fields.guideImages ?? []).find((path) => GUIDE_IMAGE_PATH_RE.test(path));
    return guide ? guideImageUrl(guide) : null;
  }
  return media.source === "guide" ? (media.images[0] ?? null) : null;
}

/**
 * The image ExerciseThumb may load: a thumbnail URL from `exerciseThumbnail` (an uploaded
 * demo or a dataset illustration) or a bare dataset path (older payloads). Anything else
 * (arbitrary URLs) is refused, so only these two origins ever reach an <img>.
 */
export function thumbnailSrc(value: string | null | undefined): { src: string; custom: boolean } | null {
  if (!value) return null;
  if (MEDIA_URL_RE.test(value)) return { src: value, custom: true };
  if (GUIDE_IMAGE_PATH_RE.test(value)) return { src: guideImageUrl(value), custom: false };
  if (value.startsWith(GUIDE_IMAGE_BASE_URL) && GUIDE_IMAGE_PATH_RE.test(value.slice(GUIDE_IMAGE_BASE_URL.length))) {
    return { src: value, custom: false };
  }
  return null;
}

/**
 * One byte range of a `size`-byte file from a Range header (RFC 9110, a single `bytes=` range):
 * null = serve the whole file (no header, another unit or several ranges), "unsatisfiable" =
 * answer 416. Suffix ranges (`bytes=-500`) and open ranges (`bytes=100-`) are supported.
 */
export function parseByteRange(header: string | null | undefined, size: number): { start: number; end: number } | "unsatisfiable" | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, first = "", last = ""] = match;
  if (first === "" && last === "") return null;
  if (size <= 0) return "unsatisfiable";
  if (first === "") {
    const suffix = Number(last);
    if (suffix === 0) return "unsatisfiable";
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(first);
  if (start >= size) return "unsatisfiable";
  const end = last === "" ? size - 1 : Math.min(Number(last), size - 1);
  if (end < start) return "unsatisfiable";
  return { start, end };
}
