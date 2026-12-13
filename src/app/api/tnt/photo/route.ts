import { NextResponse } from "next/server";
import { safeEtag } from "@/server/tnt/httpGateway";
import { getOwnMemberPhoto } from "@/server/tnt/photo";
import { requireApiUser } from "@/server/users/currentUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Identity data for one person: never stored by the browser, a proxy or the service worker. */
const PRIVATE = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
  Vary: "Cookie",
};

const notFound = () => NextResponse.json({ error: "not_found" }, { status: 404, headers: PRIVATE });

/**
 * The signed-in member's own TNT photo, shown only on their Perfil. The member always comes
 * from the session's own TNT link: the request carries no member id. 404 when there is
 * nothing to show (TNT off, unlinked, no photo, an older TNT); 503 when TNT cannot answer.
 * The bytes are passed through, never stored or logged.
 */
export async function GET(request: Request) {
  const { user, response } = await requireApiUser();
  if (response) {
    for (const [name, value] of Object.entries(PRIVATE)) response.headers.set(name, value);
    return response;
  }
  const ifNoneMatch = safeEtag(request.headers.get("if-none-match"));
  const photo = await getOwnMemberPhoto(user.id, { ifNoneMatch });
  switch (photo.kind) {
    case "absent":
      return notFound();
    case "retry":
      return NextResponse.json({ error: "unavailable" }, { status: 503, headers: { ...PRIVATE, "Retry-After": "5" } });
    case "not_modified":
      return new Response(null, { status: 304, headers: { ...PRIVATE, ...(photo.etag ? { ETag: photo.etag } : {}) } });
    case "photo":
      return new Response(Buffer.from(photo.bytes), {
        status: 200,
        headers: {
          ...PRIVATE,
          "Content-Type": photo.contentType,
          "Content-Length": String(photo.bytes.byteLength),
          "Content-Disposition": "inline",
          ...(photo.etag ? { ETag: photo.etag } : {}),
        },
      });
  }
}
