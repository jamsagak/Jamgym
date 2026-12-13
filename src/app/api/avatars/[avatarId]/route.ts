import { NextResponse } from "next/server";
import { readAvatar } from "@/server/users/avatars";
import { requireApiUser } from "@/server/users/currentUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BASE = { "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin" };

/**
 * A custom avatar, for signed-in people only (anyone in the app may see the pictures of the
 * people it shows them). The URL carries the avatar's public id, never a user id. With the
 * current `?v=` the bytes never change, so the browser keeps them for a year; an old or
 * missing version is served but not pinned in the cache.
 */
export async function GET(request: Request, { params }: { params: Promise<{ avatarId: string }> }) {
  const { response } = await requireApiUser();
  if (response) {
    response.headers.set("Cache-Control", "private, no-store, max-age=0");
    return response;
  }
  const avatar = await readAvatar((await params).avatarId);
  if (!avatar) return NextResponse.json({ error: "not_found" }, { status: 404, headers: { ...BASE, "Cache-Control": "private, no-store, max-age=0" } });
  const current = new URL(request.url).searchParams.get("v") === String(avatar.version);
  return new Response(new Uint8Array(avatar.bytes), {
    headers: {
      ...BASE,
      "Content-Type": "image/webp",
      "Content-Length": String(avatar.bytes.byteLength),
      "Content-Disposition": "inline",
      "Cache-Control": current ? "private, max-age=31536000, immutable" : "private, no-cache",
    },
  });
}
