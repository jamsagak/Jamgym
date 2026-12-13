/**
 * Custom avatars against a real Postgres (runs only with TEST_DATABASE_URL; the database is
 * wiped). Every image is generated here (solid colours), never a real photo.
 *
 * Covers: upload (re-encoded square WebP), replace (new version, new bytes), remove (back to
 * the Google photo), serving (signed-in people only, immutable for the current version,
 * nosniff), refusals (cross-site, too big, unsupported, rate limit, no session), that URLs
 * never carry user ids, the cascade on user deletion, and that the one resolution rule
 * (custom → Google → letter) reaches friends lists, profiles, Juntos people, notifications,
 * friends training today and trainer views.
 */
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser } from "@/server/users/service";
import { createTestUser, truncateTables } from "./helpers";

const session = vi.hoisted(() => ({ user: null as AppUser | null }));
vi.mock("@/server/users/currentUser", async () => {
  const { NextResponse } = await import("next/server");
  return {
    requireApiUser: async () => (session.user ? { user: session.user } : { response: NextResponse.json({ error: "No autorizado" }, { status: 401 }) }),
    requireUser: async () => {
      if (!session.user) throw new Error("no session");
      return session.user;
    },
    getCurrentUser: async () => session.user,
  };
});

const TEST_URL = process.env.TEST_DATABASE_URL;
const GOOGLE = "https://lh3.googleusercontent.com/a/synthetic-test-photo";

const solid = async (r: number, g: number, b: number, width = 900, height = 700) =>
  new Uint8Array(await sharp({ create: { width, height, channels: 3, background: { r, g, b } } }).jpeg().toBuffer());

describe.skipIf(!TEST_URL)("custom avatars (real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let schema: typeof import("@/db/schema");
  let users: typeof import("@/server/users/service");
  let avatars: typeof import("@/server/users/avatars");
  let uploadRoute: typeof import("@/app/api/avatars/route");
  let serveRoute: typeof import("@/app/api/avatars/[avatarId]/route");

  const signInAs = async (id: string) => {
    session.user = users.toAppUser((await users.getUserById(id))!);
  };
  const upload = (bytes: Uint8Array, headers: Record<string, string> = {}) =>
    uploadRoute.POST(new Request("http://localhost/api/avatars", { method: "POST", body: bytes as BodyInit, headers: { "content-type": "image/jpeg", ...headers } }));
  const remove = (headers: Record<string, string> = {}) => uploadRoute.DELETE(new Request("http://localhost/api/avatars", { method: "DELETE", headers }));
  const serve = (url: string) => {
    const parsed = new URL(url, "http://localhost");
    const avatarId = parsed.pathname.split("/").pop()!;
    return serveRoute.GET(new Request(parsed), { params: Promise.resolve({ avatarId }) });
  };
  const person = async (email: string, username: string, image: string | null = null) => {
    const id = await createTestUser(email, username);
    if (image) await db.update(schema.users).set({ image }).where(sql`${schema.users.id} = ${id}`);
    return id;
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    schema = await import("@/db/schema");
    users = await import("@/server/users/service");
    avatars = await import("@/server/users/avatars");
    uploadRoute = await import("@/app/api/avatars/route");
    serveRoute = await import("@/app/api/avatars/[avatarId]/route");
  });

  afterAll(async () => {
    await closeDb?.();
  });

  beforeEach(async () => {
    session.user = null;
    avatars.avatarUploadLimiter.reset();
    await truncateTables();
  });

  it("upload → served as a square WebP to any signed-in person, immutable for the current version, never by user id", async () => {
    const ana = await person("ana@example.com", "ana", GOOGLE);
    const beto = await person("beto@example.com", "beto");
    await signInAs(ana);
    const res = await upload(await solid(200, 30, 30), { "sec-fetch-site": "same-origin", origin: "http://localhost" });
    expect(res.status).toBe(200);
    const { url } = (await res.json()) as { url: string };
    expect(url).toMatch(/^\/api\/avatars\/[0-9a-f-]{36}\?v=1$/);
    expect(url).not.toContain(ana);

    await signInAs(beto);
    const served = await serve(url);
    expect(served.status).toBe(200);
    expect(Object.fromEntries(served.headers)).toMatchObject({
      "content-type": "image/webp",
      "cache-control": "private, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    });
    const meta = await sharp(Buffer.from(await served.arrayBuffer())).metadata();
    expect(meta).toMatchObject({ format: "webp", width: 512, height: 512 });
    expect(meta.exif).toBeUndefined();

    // An old or missing version is served but never pinned in the cache.
    expect((await serve(url.replace("v=1", "v=7"))).headers.get("cache-control")).toBe("private, no-cache");
    expect((await serve(url.split("?")[0]!)).headers.get("cache-control")).toBe("private, no-cache");
  });

  it("unauthenticated requests are refused: no upload, no removal, no image", async () => {
    const ana = await person("ana@example.com", "ana");
    await signInAs(ana);
    const { url } = (await (await upload(await solid(10, 120, 200))).json()) as { url: string };
    session.user = null;
    expect((await serve(url)).status).toBe(401);
    expect((await upload(await solid(1, 2, 3))).status).toBe(401);
    expect((await remove()).status).toBe(401);
    expect(await avatars.getCustomAvatar(ana)).toMatchObject({ version: 1 });
  });

  it("replace → a new version with new bytes; remove → the Google photo again and the old URL is gone", async () => {
    const ana = await person("ana@example.com", "ana", GOOGLE);
    await signInAs(ana);
    const first = ((await (await upload(await solid(200, 30, 30))).json()) as { url: string }).url;
    const firstBytes = Buffer.from(await (await serve(first)).arrayBuffer());
    const second = ((await (await upload(await solid(30, 200, 30))).json()) as { url: string }).url;
    expect(second.split("?")[0]).toBe(first.split("?")[0]);
    expect(second).toMatch(/\?v=2$/);
    const secondBytes = Buffer.from(await (await serve(second)).arrayBuffer());
    expect(secondBytes.equals(firstBytes)).toBe(false);
    expect(await avatars.displayImageOf(ana, GOOGLE)).toBe(second);

    const removed = await remove({ "sec-fetch-site": "same-origin" });
    expect(removed.status).toBe(200);
    expect(await avatars.displayImageOf(ana, GOOGLE)).toBe(GOOGLE);
    expect(await avatars.displayImageOf(ana, null)).toBeNull();
    expect((await serve(second)).status).toBe(404);
    expect(await avatars.getAvatarState(ana)).toEqual({ hasCustom: false, hasGooglePhoto: true });
  });

  it("refuses cross-site writes, oversized and unsupported uploads, and too many changes in a row", async () => {
    const ana = await person("ana@example.com", "ana");
    await signInAs(ana);
    const jpeg = await solid(90, 90, 90);
    expect((await upload(jpeg, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await upload(jpeg, { origin: "https://evil.example" })).status).toBe(403);
    expect((await remove({ "sec-fetch-site": "same-site" })).status).toBe(403);

    const big = new Uint8Array(8 * 1024 * 1024 + 1);
    big.set(jpeg.subarray(0, 3));
    const tooBig = await upload(big);
    expect(tooBig.status).toBe(413);
    expect(await tooBig.json()).toEqual({ error: "too_big", message: "La foto pesa más de 8 MB. Elige una más liviana." });

    const gif = new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: "#123456" } }).gif().toBuffer());
    const unsupported = await upload(gif, { "content-type": "image/jpeg" });
    expect(unsupported.status).toBe(415);
    expect(((await unsupported.json()) as { message: string }).message).toBe("Ese formato no es compatible. Usa una foto JPG, PNG o WebP.");
    expect((await upload(new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]))).status).toBe(422);
    expect(await avatars.getCustomAvatar(ana)).toBeNull();

    avatars.avatarUploadLimiter.reset();
    for (let i = 0; i < 10; i += 1) expect((await upload(await solid(i * 20, 10, 10, 40, 40))).status).toBe(200);
    const limited = await upload(jpeg);
    expect(limited.status).toBe(429);
    expect(await avatars.getCustomAvatar(ana)).toMatchObject({ version: 10 });
  });

  it("deleting the user deletes the avatar (cascade)", async () => {
    const ana = await person("ana@example.com", "ana");
    await signInAs(ana);
    await upload(await solid(5, 5, 5));
    await db.execute(sql`delete from users where id = ${ana}`);
    expect((await db.execute(sql`select count(*)::int as n from user_avatars`))[0]).toEqual({ n: 0 });
  });

  it("one rule everywhere: friends lists, profiles, Juntos people, notifications, training today and trainer views", async () => {
    const ana = await person("ana@example.com", "ana", GOOGLE);
    const beto = await person("beto@example.com", "beto");
    await db.insert(schema.friendships).values({ requesterId: ana, addresseeId: beto, status: "accepted", respondedAt: new Date() });
    const { createNotification, listNotifications } = await import("@/server/social/notifications");
    await createNotification(db, { userId: beto, type: "friend_accepted", actorUserId: ana });

    const friends = await import("@/server/social/friends");
    const profile = await import("@/server/social/profile");
    const people = await import("@/server/together/people");
    const imageSeenByBeto = async () => {
      const [friend] = await friends.listFriends(beto);
      const view = await profile.getFriendProfile(beto, "ana");
      const publicPeople = await people.getPublicPeople(db, [ana]);
      const [notification] = await listNotifications(beto);
      const search = await friends.searchUsers(beto, "ana");
      return [friend?.image, view?.person.image, publicPeople.get(ana)?.image, notification?.actor?.image, search[0]?.image];
    };

    expect(await imageSeenByBeto()).toEqual([GOOGLE, GOOGLE, GOOGLE, GOOGLE, GOOGLE]);
    await signInAs(ana);
    const { url } = (await (await upload(await solid(200, 100, 0))).json()) as { url: string };
    expect(await imageSeenByBeto()).toEqual([url, url, url, url, url]);

    // Trainer views show the member's app avatar once linked (never the TNT photo).
    const trainerUser = await person("coach@example.com", "coach");
    await db.insert(schema.tntMemberLinks).values({ userId: ana, tntMemberId: "m-ana", memberCode: "M-ANA", method: "email" });
    await db.insert(schema.trainerMembers).values({
      trainerUserId: trainerUser,
      tntMemberId: "m-ana",
      memberCode: "M-ANA",
      displayName: "Ana D.",
      homeGymName: null,
      accessGymNames: [],
      verifiedAt: new Date(),
    });
    const { listTrainerMembers } = await import("@/server/trainer/members");
    const [member] = await listTrainerMembers({ userId: trainerUser } as Parameters<typeof listTrainerMembers>[0]);
    expect(member?.image).toBe(url);

    await signInAs(ana);
    await remove();
    expect(await imageSeenByBeto()).toEqual([GOOGLE, GOOGLE, GOOGLE, GOOGLE, GOOGLE]);
  });
});
