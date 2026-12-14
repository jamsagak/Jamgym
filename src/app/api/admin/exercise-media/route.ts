import { NextResponse } from "next/server";
import { MEDIA_ERROR_MESSAGES, MEDIA_VIDEO_MAX_BYTES, type MediaUploadError } from "@/domain/exerciseMedia";
import { isSameOriginRequest as sameOrigin } from "@/lib/sameOrigin";
import { MediaUploadRejected, saveExerciseMediaUpload } from "@/server/exercises/media";
import { requireApiUser } from "@/server/users/currentUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

const STATUS: Record<MediaUploadError, number> = {
  empty: 400,
  too_big: 413,
  gif_too_large: 413,
  unsupported: 415,
  poster_unsupported: 415,
  unreadable: 422,
  rate_limited: 429,
  storage_disabled: 503,
  forbidden: 403,
  cross_origin: 403,
};

function rejected(code: MediaUploadError) {
  return NextResponse.json({ error: code, message: MEDIA_ERROR_MESSAGES[code] }, { status: STATUS[code], headers: NO_STORE });
}

/**
 * Uploads an exercise demo (admins only). Body: the raw file — a photo (JPEG, PNG, WebP; up to
 * 15 MB, re-encoded to WebP), a GIF (up to 15 MB) or a video (MP4, MOV, WebM; up to 100 MB).
 * The type is read from the bytes. `?purpose=poster` accepts photos and GIFs only (a video's
 * cover). 200 `{ id, kind, url }`; the exercise points at it once the admin form is saved.
 *
 * The middleware does NOT run for this path (see src/middleware.ts): Next 15 buffers a copy
 * of every body the middleware sees and cuts it at 10 MB (experimental
 * middlewareClientMaxBodySize), which would truncate videos. The session, the membership gate
 * and the admin role are checked here instead (requireApiUser + the service's admin check),
 * and the body is streamed to disk with its size counted, never buffered whole.
 */
export async function POST(request: Request) {
  const { user, response } = await requireApiUser();
  if (response) return response;
  if (!user.isAdmin) return rejected("forbidden");
  if (!sameOrigin(request)) return rejected("cross_origin");
  if (Number(request.headers.get("content-length") ?? "0") > MEDIA_VIDEO_MAX_BYTES) return rejected("too_big");
  const purpose = new URL(request.url).searchParams.get("purpose") === "poster" ? "poster" : "media";
  try {
    const saved = await saveExerciseMediaUpload(user, request.body, { purpose });
    return NextResponse.json(saved, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof MediaUploadRejected) return rejected(error.code);
    throw error;
  }
}
