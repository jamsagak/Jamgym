/**
 * Files of uploaded exercise demos on the media disk.
 *
 * MEDIA_DIR is the folder (in production a persistent volume, e.g. /app/data/media on
 * Easypanel). In production uploads are enabled ONLY when MEDIA_DIR is set: the container's
 * own filesystem is thrown away on every deploy. Outside production it defaults to
 * ./data/media (git-ignored).
 *
 * File names come from the server only ("<uuid>.<ext>", checked by MEDIA_FILE_RE), so a path
 * can never leave the folder. Writes are atomic: a temp file in the same folder, then rename.
 */
import { randomUUID } from "node:crypto";
import { mkdir, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";

export const MEDIA_FILE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|gif|mp4|mov|webm)$/;

type Env = Record<string, string | undefined>;

/** The media folder, or null when uploads are off (production without MEDIA_DIR). */
export function mediaDir(env: Env = process.env): string | null {
  const configured = env.MEDIA_DIR?.trim();
  if (configured) return path.resolve(configured);
  if (env.NODE_ENV === "production") return null;
  return path.join(process.cwd(), "data", "media");
}

export const isMediaStorageEnabled = (env: Env = process.env): boolean => mediaDir(env) !== null;

/** Absolute path of a stored file, or null for a name the server could not have generated. */
export function mediaFilePath(fileName: string, env: Env = process.env): string | null {
  const dir = mediaDir(env);
  if (!dir || !MEDIA_FILE_RE.test(fileName)) return null;
  return path.join(dir, fileName);
}

/** Creates the media folder if needed and returns it (throws when storage is off). */
export async function ensureMediaDir(env: Env = process.env): Promise<string> {
  const dir = mediaDir(env);
  if (!dir) throw new Error("media storage is not configured (MEDIA_DIR)");
  await mkdir(dir, { recursive: true });
  return dir;
}

const TEMP_FILE_RE = /^\.upload-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp(\.webp)?$/;

/** True for a temp file an upload writes (tempMediaPath, plus the re-encoded ".webp" next to it). */
export const isTempMediaFile = (name: string): boolean => TEMP_FILE_RE.test(name);

/** A new temp file path in the media folder (same filesystem, so rename is atomic). */
export async function tempMediaPath(env: Env = process.env): Promise<string> {
  const dir = await ensureMediaDir(env);
  return path.join(dir, `.upload-${randomUUID()}.tmp`);
}

/** Moves a finished temp file to its final name (atomic on the same filesystem). */
export async function commitMediaFile(tempPath: string, fileName: string, env: Env = process.env): Promise<string> {
  const target = mediaFilePath(fileName, env);
  if (!target) throw new Error(`invalid media file name: ${fileName}`);
  await rename(tempPath, target);
  return target;
}

/** Deletes a file, ignoring a missing one (best effort). */
export async function removeFileQuietly(filePath: string): Promise<void> {
  await unlink(filePath).catch(() => undefined);
}

/** Size of a stored file, or null when it is missing. */
export async function mediaFileSize(fileName: string, env: Env = process.env): Promise<number | null> {
  const filePath = mediaFilePath(fileName, env);
  if (!filePath) return null;
  try {
    const info = await stat(filePath);
    return info.isFile() ? info.size : null;
  } catch {
    return null;
  }
}
