import { NextResponse } from "next/server";
import { AVATAR_ERROR_MESSAGES, AVATAR_UPLOAD_MAX_BYTES, type AvatarUploadError } from "@/domain/avatar";
import { requestHost } from "@/lib/canonicalHost";
import { AvatarUploadRejected, removeAvatar, saveAvatar } from "@/server/users/avatars";
import { requireApiUser } from "@/server/users/currentUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

const STATUS: Record<AvatarUploadError, number> = { empty: 400, too_big: 413, unsupported: 415, unreadable: 422, rate_limited: 429 };

function rejected(code: AvatarUploadError) {
  return NextResponse.json({ error: code, message: AVATAR_ERROR_MESSAGES[code] }, { status: STATUS[code], headers: NO_STORE });
}

/**
 * Cookie-authenticated writes must come from the app itself: refuse cross-site requests
 * (Sec-Fetch-Site from browsers, and an Origin that is not this host).
 */
function sameOrigin(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host.toLowerCase() === (requestHost(request.headers) ?? new URL(request.url).host.toLowerCase());
  } catch {
    return false;
  }
}

/** The request body, or null once it grows past `max` bytes (the rest is not read). */
async function readBody(request: Request, max: number): Promise<Uint8Array | null> {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Sets the signed-in person's custom avatar. Body: the raw image file (JPEG, PNG or WebP,
 * at most 8 MB; the type is read from the bytes). 200 `{ url }` with the new avatar URL.
 */
export async function POST(request: Request) {
  const { user, response } = await requireApiUser();
  if (response) return response;
  if (!sameOrigin(request)) return NextResponse.json({ error: "forbidden" }, { status: 403, headers: NO_STORE });
  if (Number(request.headers.get("content-length") ?? "0") > AVATAR_UPLOAD_MAX_BYTES) return rejected("too_big");
  const upload = await readBody(request, AVATAR_UPLOAD_MAX_BYTES);
  if (!upload) return rejected("too_big");
  try {
    const { url } = await saveAvatar(user.id, upload);
    return NextResponse.json({ url }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof AvatarUploadRejected) return rejected(error.code);
    throw error;
  }
}

/** Removes the custom avatar: the Google photo (or the initial) shows again. */
export async function DELETE(request: Request) {
  const { user, response } = await requireApiUser();
  if (response) return response;
  if (!sameOrigin(request)) return NextResponse.json({ error: "forbidden" }, { status: 403, headers: NO_STORE });
  await removeAvatar(user.id);
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
