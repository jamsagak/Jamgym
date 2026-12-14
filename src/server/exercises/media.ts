/**
 * Uploaded exercise demos (admins only): ingestion, lookup for serving, the select columns
 * every exercise query uses to resolve what to show (domain/exerciseMedia.ts), and cleanup of
 * files no exercise uses.
 *
 * An upload is streamed to a temp file on the media disk while its size is counted (it stops
 * at the limit of its type, read from the first bytes, never from Content-Type or a name):
 * - JPEG / PNG / WebP photos are decoded and re-encoded by sharp to WebP (EXIF orientation
 *   applied, at most 1600 px, no metadata: EXIF and GPS are dropped), at most 15 MB in;
 * - GIFs are kept as they are once sharp can decode them (animation intact), at most 15 MB,
 *   2048 px a side and 300 MP across all frames (phones decode every frame);
 * - MP4 / MOV / WebM videos are kept as they are, at most 100 MB. MP4 and MOV are scrubbed
 *   first: their metadata boxes (GPS location, device model, XMP) become zeroed `free` boxes of
 *   the same size (domain/videoMetadata.ts), so nothing else changes. WebM is not scrubbed
 *   (phone cameras record MP4 / MOV; WebM comes from editors and screen recorders).
 * The final file is "<row id>.<ext>" (atomic rename) and the row records type and size.
 */
import { randomUUID } from "node:crypto";
import { open, readdir, readFile, stat, writeFile, type FileHandle } from "node:fs/promises";
import path from "node:path";
import { and, eq, getTableColumns, inArray, lt, sql, type SQL } from "drizzle-orm";
import sharp from "sharp";
import { getDb, type DbExecutor } from "@/db/client";
import { exerciseMedia, exercises } from "@/db/schema";
import {
  MEDIA_IMAGE_MAX_SIDE,
  resolveExerciseMedia,
  type ExerciseDisplayMedia,
  SNIFF_BYTES,
  gifWithinLimits,
  isMediaId,
  maxBytesFor,
  mediaKindOf,
  mediaUrl,
  sniffMediaType,
  storedExtension,
  type MediaKind,
  type MediaUploadError,
  type MediaUploadType,
} from "@/domain/exerciseMedia";
import { isMetadataBox, neutralizeBox, readBoxHeader, scrubMetadataBoxes } from "@/domain/videoMetadata";
import { createRateLimiter } from "../rateLimit";
import { commitMediaFile, isMediaStorageEnabled, isTempMediaFile, mediaDir, mediaFilePath, removeFileQuietly, tempMediaPath } from "../media/storage";

type Actor = { id: string; isAdmin: boolean };

export class MediaUploadRejected extends Error {
  constructor(readonly code: MediaUploadError) {
    super(`media upload rejected: ${code}`);
    this.name = "MediaUploadRejected";
  }
}

/**
 * Select these next to the exercise columns to resolve its demo (resolveExerciseMedia /
 * exerciseThumbnail). `mediaKind` is a primary-key lookup of the custom demo.
 */
export const exerciseMediaColumns = {
  guideImages: exercises.guideImages,
  mediaId: exercises.mediaId,
  mediaKind: sql<MediaKind | null>`(select ${exerciseMedia.kind} from ${exerciseMedia} where ${exerciseMedia.id} = ${exercises.mediaId})`,
  posterMediaId: exercises.posterMediaId,
};

/** Full exercise columns plus the kind of its custom demo (for queries that need whole rows). */
export const exerciseWithMediaColumns = { ...getTableColumns(exercises), mediaKind: exerciseMediaColumns.mediaKind };

/** At most this many uploads per admin and window (each one may re-encode an image). */
export const mediaUploadLimiter = createRateLimiter({ limit: 30, windowMs: 15 * 60_000 });

/** Decoder guard: refuse absurd pixel counts (decompression bombs) before allocating them. */
const MAX_INPUT_PIXELS = 60_000_000;
const SHARP_FORMATS: Partial<Record<MediaUploadType, string>> = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };

export interface SavedMedia {
  id: string;
  kind: MediaKind;
  url: string;
}

/**
 * Stores an uploaded demo (the raw request body). `purpose: "poster"` accepts photos and GIFs
 * only (the cover of a video). Throws MediaUploadRejected with the reason.
 */
export async function saveExerciseMediaUpload(
  actor: Actor,
  body: ReadableStream<Uint8Array> | null,
  opts: { purpose?: "media" | "poster"; now?: Date } = {},
): Promise<SavedMedia> {
  if (!actor.isAdmin) throw new MediaUploadRejected("forbidden");
  if (!isMediaStorageEnabled()) throw new MediaUploadRejected("storage_disabled");
  const now = opts.now ?? new Date();
  if (!mediaUploadLimiter.hit(actor.id, now.getTime())) throw new MediaUploadRejected("rate_limited");
  if (!body) throw new MediaUploadRejected("empty");

  const tempPath = await tempMediaPath().catch(storageError);
  try {
    const { type, size } = await streamToFile(body, tempPath);
    if (opts.purpose === "poster" && mediaKindOf(type) === "video") throw new MediaUploadRejected("poster_unsupported");
    const id = randomUUID();
    const fileName = `${id}.${storedExtension(type)}`;
    const kind = mediaKindOf(type);
    let stored: { mime: string; bytes: number; width: number | null; height: number | null };
    // Photos and GIFs (at most 15 MB) are decoded from memory: sharp never holds the temp file
    // open (on Windows an open file can be neither renamed nor deleted).
    if (kind === "image") {
      const encoded = await encodeImage(await readFile(tempPath), type);
      // Written next to the final file, then renamed: a reader never sees a partial file.
      const encodedTemp = `${tempPath}.webp`;
      await removeFileQuietly(tempPath);
      try {
        await writeFile(encodedTemp, encoded.data);
        await commitMediaFile(encodedTemp, fileName);
      } catch (error) {
        await removeFileQuietly(encodedTemp);
        throw error;
      }
      stored = { mime: "image/webp", bytes: encoded.data.byteLength, width: encoded.width, height: encoded.height };
    } else {
      const dims = kind === "gif" ? await checkGif(await readFile(tempPath)) : { width: null, height: null };
      if (type === "video/mp4" || type === "video/quicktime") await scrubVideoMetadata(tempPath);
      await commitMediaFile(tempPath, fileName);
      stored = { mime: type, bytes: size, ...dims };
    }
    try {
      await getDb()
        .insert(exerciseMedia)
        .values({ id, kind, fileName, createdBy: actor.id, createdAt: now, ...stored });
    } catch (error) {
      const finalPath = mediaFilePath(fileName);
      if (finalPath) await removeFileQuietly(finalPath);
      throw error;
    }
    return { id, kind, url: mediaUrl(id) };
  } finally {
    await removeFileQuietly(tempPath);
  }
}

/** A media folder that cannot be written (a volume mounted read-only or owned by root) is "storage off". */
function storageError(error: unknown): never {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "EACCES" || code === "EPERM" || code === "EROFS") {
    console.error("[exercise-media] media folder is not writable", code);
    throw new MediaUploadRejected("storage_disabled");
  }
  throw error;
}

/** Streams `body` into `filePath`, sniffing the type from the first bytes and enforcing its size limit. */
async function streamToFile(body: ReadableStream<Uint8Array>, filePath: string): Promise<{ type: MediaUploadType; size: number }> {
  const file = await open(filePath, "wx").catch(storageError);
  const reader = body.getReader();
  let head: Uint8Array[] = [];
  let headSize = 0;
  let type: MediaUploadType | null = null;
  let size = 0;
  const fail = async (code: MediaUploadError): Promise<never> => {
    await reader.cancel().catch(() => undefined);
    throw new MediaUploadRejected(code);
  };
  const flushHead = async () => {
    const joined = concat(head, headSize);
    head = [];
    type = sniffMediaType(joined);
    if (!type) await fail("unsupported");
    if (size > maxBytesFor(type!)) await fail("too_big");
    await file.write(joined);
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value?.byteLength) continue;
      size += value.byteLength;
      if (type) {
        if (size > maxBytesFor(type)) await fail("too_big");
        await file.write(value);
        continue;
      }
      head.push(value);
      headSize += value.byteLength;
      if (headSize >= SNIFF_BYTES) await flushHead();
    }
    if (size === 0) throw new MediaUploadRejected("empty");
    if (!type) await flushHead();
    return { type: type!, size };
  } finally {
    await file.close();
  }
}

function concat(chunks: Uint8Array[], size: number): Uint8Array {
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** Re-encodes a photo: auto-oriented, at most MEDIA_IMAGE_MAX_SIDE px, WebP, no metadata. */
async function encodeImage(input: Buffer, type: MediaUploadType): Promise<{ data: Buffer; width: number; height: number }> {
  const options = { failOn: "error", limitInputPixels: MAX_INPUT_PIXELS, animated: false } as const;
  try {
    const meta = await sharp(input, options).metadata();
    // The decoder must agree with the magic bytes (a polyglot file is refused).
    if (meta.format !== SHARP_FORMATS[type] || !meta.width || !meta.height) throw new MediaUploadRejected("unsupported");
    // sharp writes no metadata unless asked (no keepMetadata / withMetadata): EXIF and GPS are gone.
    const { data, info } = await sharp(input, options)
      .rotate()
      .resize(MEDIA_IMAGE_MAX_SIDE, MEDIA_IMAGE_MAX_SIDE, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  } catch (error) {
    if (error instanceof MediaUploadRejected) throw error;
    throw new MediaUploadRejected("unreadable");
  }
}

/**
 * A GIF is kept as uploaded once sharp reads its header and decodes its first frame, and only
 * when phones can afford to decode all of it (side and total pixels across frames are capped).
 */
async function checkGif(input: Buffer): Promise<{ width: number; height: number }> {
  try {
    const meta = await sharp(input, { failOn: "error", animated: true, limitInputPixels: false }).metadata();
    const width = meta.width ?? 0;
    const height = meta.pageHeight ?? meta.height ?? 0;
    if (meta.format !== "gif" || !width || !height) throw new MediaUploadRejected("unsupported");
    if (!gifWithinLimits(width, height, meta.pages ?? 1)) throw new MediaUploadRejected("gif_too_large");
    await sharp(input, { failOn: "error", animated: false, limitInputPixels: MAX_INPUT_PIXELS }).resize(8, 8).raw().toBuffer();
    return { width, height };
  } catch (error) {
    if (error instanceof MediaUploadRejected) throw error;
    throw new MediaUploadRejected("unreadable");
  }
}

/** Largest `moov` box read into memory to scrub (a 100 MB video's index is a few MB). */
const MAX_MOOV_BYTES = 64 * 1024 * 1024;

/**
 * Scrubs an MP4 / MOV file in place (see domain/videoMetadata.ts): walks the top-level boxes,
 * frees metadata boxes there and inside `moov`. A file whose box structure cannot be walked, or
 * without a `moov`, is refused (it would not play, and could not be scrubbed).
 */
async function scrubVideoMetadata(filePath: string): Promise<number> {
  const file = await open(filePath, "r+");
  try {
    const { size } = await file.stat();
    let offset = 0;
    let scrubbed = 0;
    let sawMoov = false;
    while (size - offset >= 8) {
      const head = new Uint8Array(32);
      const { bytesRead } = await file.read(head, 0, head.length, offset);
      const bytes = head.subarray(0, bytesRead);
      const header = readBoxHeader(bytes, 0, size - offset);
      if (!header) throw new MediaUploadRejected("unreadable");
      if (isMetadataBox(bytes, 0, header)) {
        await freeBoxInFile(file, offset, header);
        scrubbed++;
      } else if (header.type === "moov") {
        if (header.size > MAX_MOOV_BYTES) throw new MediaUploadRejected("unreadable");
        const moov = new Uint8Array(header.size);
        const read = await file.read(moov, 0, header.size, offset);
        if (read.bytesRead !== header.size) throw new MediaUploadRejected("unreadable");
        const inner = scrubMetadataBoxes(moov, header.headerSize, header.size);
        if (inner === null) throw new MediaUploadRejected("unreadable");
        if (inner > 0) await file.write(moov, 0, moov.length, offset);
        scrubbed += inner;
        sawMoov = true;
      }
      offset += header.size;
    }
    if (!sawMoov) throw new MediaUploadRejected("unreadable");
    return scrubbed;
  } finally {
    await file.close();
  }
}

/** neutralizeBox for a top-level box, written in chunks (it may be large). */
async function freeBoxInFile(file: FileHandle, offset: number, header: { headerSize: number; size: number; type: string }): Promise<void> {
  const head = new Uint8Array(header.headerSize);
  await file.read(head, 0, head.length, offset);
  neutralizeBox(head, 0, { ...header, size: header.headerSize });
  await file.write(head, 0, head.length, offset);
  const zeros = new Uint8Array(64 * 1024);
  for (let at = offset + header.headerSize; at < offset + header.size; at += zeros.length) {
    await file.write(zeros, 0, Math.min(zeros.length, offset + header.size - at), at);
  }
}

/** The stored demo behind a media URL, or null (unknown or malformed id). */
export async function getStoredMedia(id: string): Promise<{ id: string; kind: MediaKind; mime: string; fileName: string } | null> {
  if (!isMediaId(id)) return null;
  const [row] = await getDb()
    .select({ id: exerciseMedia.id, kind: exerciseMedia.kind, mime: exerciseMedia.mime, fileName: exerciseMedia.fileName })
    .from(exerciseMedia)
    .where(eq(exerciseMedia.id, id.toLowerCase()))
    .limit(1);
  return row ?? null;
}

/** Kind of each existing media id (to validate what an exercise points at). */
export async function mediaKinds(ids: readonly string[], db: DbExecutor = getDb()): Promise<Map<string, MediaKind>> {
  const valid = [...new Set(ids.filter(isMediaId).map((id) => id.toLowerCase()))];
  if (!valid.length) return new Map();
  const rows = await db.select({ id: exerciseMedia.id, kind: exerciseMedia.kind }).from(exerciseMedia).where(inArray(exerciseMedia.id, valid));
  return new Map(rows.map((r) => [r.id, r.kind]));
}

/**
 * A demo no exercise points at. The foreign keys are ON DELETE RESTRICT as well: an exercise
 * saved concurrently (not visible to this statement's snapshot) makes the delete fail instead
 * of silently losing its new demo.
 */
const unreferenced = sql`not exists (select 1 from ${exercises} where ${exercises.mediaId} = ${exerciseMedia.id} or ${exercises.posterMediaId} = ${exerciseMedia.id})`;

async function deleteRowsAndFiles(where: SQL | undefined): Promise<number> {
  const deleted = await getDb().delete(exerciseMedia).where(where).returning({ fileName: exerciseMedia.fileName });
  for (const { fileName } of deleted) {
    const filePath = mediaFilePath(fileName);
    if (filePath) await removeFileQuietly(filePath);
  }
  return deleted.length;
}

/** Deletes these demos (row and file) when no exercise uses them any more. Best effort; returns how many. */
export async function deleteMediaIfUnused(ids: readonly (string | null | undefined)[]): Promise<number> {
  const valid = [...new Set(ids.filter((id): id is string => !!id && isMediaId(id)))];
  if (!valid.length) return 0;
  return deleteRowsAndFiles(and(inArray(exerciseMedia.id, valid), unreferenced));
}

/**
 * Uploads no exercise ended up using (the form was left without saving), older than
 * `olderThanMs`, plus temp files an interrupted upload left on the disk (crash or restart).
 */
export async function cleanupOrphanMedia(now: Date = new Date(), olderThanMs = 24 * 60 * 60_000): Promise<number> {
  await sweepStaleTempFiles(now.getTime() - olderThanMs);
  return deleteRowsAndFiles(and(lt(exerciseMedia.createdAt, new Date(now.getTime() - olderThanMs)), unreferenced));
}

/** Deletes temp upload files last modified before `cutoffMs`. Best effort. */
async function sweepStaleTempFiles(cutoffMs: number): Promise<void> {
  const dir = mediaDir();
  if (!dir) return;
  const names = await readdir(dir).catch(() => [] as string[]);
  for (const name of names) {
    if (!isTempMediaFile(name)) continue;
    const filePath = path.join(dir, name);
    const info = await stat(filePath).catch(() => null);
    if (info?.isFile() && info.mtimeMs < cutoffMs) await removeFileQuietly(filePath);
  }
}

/** What one exercise row shows (detail page): its custom demo, else its guide illustrations. */
export async function displayMediaOf(row: { guideImages: string[] | null; mediaId: string | null; posterMediaId: string | null }): Promise<ExerciseDisplayMedia> {
  const kinds = row.mediaId ? await mediaKinds([row.mediaId]) : new Map<string, MediaKind>();
  return resolveExerciseMedia({ ...row, mediaKind: row.mediaId ? (kinds.get(row.mediaId) ?? null) : null });
}

/** Ids of the custom demos an exercise row points at. */
export const mediaIdsOf = (row: { mediaId: string | null; posterMediaId: string | null }) =>
  [row.mediaId, row.posterMediaId].filter((id): id is string => !!id);

