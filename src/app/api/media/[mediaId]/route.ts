import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { parseByteRange } from "@/domain/exerciseMedia";
import { getStoredMedia } from "@/server/exercises/media";
import { mediaFilePath, mediaFileSize } from "@/server/media/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BASE = { "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin" };
/** Ids are unique and files never change: the browser keeps them for a year. */
const IMMUTABLE = "public, max-age=31536000, immutable";

function notFound() {
  return NextResponse.json({ error: "not_found" }, { status: 404, headers: { ...BASE, "Cache-Control": "no-store" } });
}

/**
 * An exercise demo (photo, GIF or video). Public: demos are not private, and the middleware
 * lets /api/media/* through without a session (lib/auth.ts isPublicPath). The file is found by
 * the id's database row only (the URL never names a file, so no path can be traversed), its
 * Content-Type comes from the row, and single byte ranges are served (206), which iOS Safari
 * needs to play videos.
 */
export async function GET(request: Request, { params }: { params: Promise<{ mediaId: string }> }) {
  const media = await getStoredMedia((await params).mediaId);
  if (!media) return notFound();
  const filePath = mediaFilePath(media.fileName);
  const size = await mediaFileSize(media.fileName);
  if (!filePath || size === null) return notFound();

  const etag = `"${media.id}"`;
  const headers: Record<string, string> = {
    ...BASE,
    "Content-Type": media.mime,
    "Content-Disposition": "inline",
    "Accept-Ranges": "bytes",
    "Cache-Control": IMMUTABLE,
    ETag: etag,
  };
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });

  const range = parseByteRange(request.headers.get("range"), size);
  if (range === "unsatisfiable") {
    return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
  }
  const { start, end } = range ?? { start: 0, end: size - 1 };
  const length = size === 0 ? 0 : end - start + 1;
  const body = length === 0 ? null : (Readable.toWeb(createReadStream(filePath, { start, end })) as ReadableStream<Uint8Array>);
  return new Response(body, {
    status: range ? 206 : 200,
    headers: { ...headers, "Content-Length": String(length), ...(range ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}) },
  });
}
