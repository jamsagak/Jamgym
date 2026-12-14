/**
 * Exercise library admin against a real Postgres (runs only with TEST_DATABASE_URL; the database
 * is wiped) and a temporary media folder (MEDIA_DIR). Every image is generated here (solid
 * colours) and every video is a synthetic byte string, never real media.
 *
 * Covers: admins only (services and upload route), create (unique slug, manual, category →
 * muscle group, audit), edit (slug never changes, cleared lists stay [], type locked once
 * logged), archive / restore (hidden from lists and pickers, routines keep working), categories
 * (create, duplicate names, rename, reorder, archive rules), the seed respecting admin edits,
 * uploads (re-encoded photos, kept GIFs and videos, limits, refusals), serving (Range 206 / 416,
 * ETag, unknown and malformed ids 404) and media cleanup.
 */
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { and, eq, isNull } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MUSCLE_GROUP_LABELS, MUSCLE_GROUPS } from "@/domain/types";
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
const SAME_ORIGIN = { "sec-fetch-site": "same-origin", origin: "http://localhost" };

const jpeg = async (r: number, g: number, b: number, width = 2400, height = 1200) =>
  new Uint8Array(await sharp({ create: { width, height, channels: 3, background: { r, g, b } } }).jpeg().toBuffer());
const gif = async () => new Uint8Array(await sharp({ create: { width: 40, height: 30, channels: 3, background: { r: 9, g: 9, b: 9 } } }).gif().toBuffer());
const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));
const sizeBytes = (size: number) => [(size >>> 24) & 0xff, (size >>> 16) & 0xff, (size >>> 8) & 0xff, size & 0xff];
const box = (type: string, ...children: number[][]) => {
  const payload = children.flat();
  return [...sizeBytes(8 + payload.length), ...ascii(type), ...payload];
};
/**
 * Not a playable video, but a well-formed MP4 box layout: ftyp, moov (with a recording location
 * in udta when given) and an mdat of filler bytes up to `size`.
 */
const fakeMp4 = (size = 4096, location?: string) => {
  const ftyp = box("ftyp", ascii("isom"), [0, 0, 2, 0], ascii("isomiso2avc1mp41"));
  const moov = box("moov", box("mvhd", new Array(20).fill(1)), ...(location ? [box("udta", box("©xyz", ascii(location)))] : []));
  const out = new Uint8Array(size);
  out.set([...ftyp, ...moov, ...sizeBytes(size - ftyp.length - moov.length), ...ascii("mdat")]);
  for (let i = ftyp.length + moov.length + 8; i < size; i++) out[i] = i % 251;
  return out;
};

describe.skipIf(!TEST_URL)("exercise library admin (real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let schema: typeof import("@/db/schema");
  let users: typeof import("@/server/users/service");
  let admin: typeof import("@/server/exercises/admin");
  let categories: typeof import("@/server/exercises/categories");
  let media: typeof import("@/server/exercises/media");
  let exerciseService: typeof import("@/server/exercises/service");
  let editor: typeof import("@/server/routines/editor");
  let seedModule: typeof import("@/db/seed");
  let uploadRoute: typeof import("@/app/api/admin/exercise-media/route");
  let serveRoute: typeof import("@/app/api/media/[mediaId]/route");
  let mediaDir: string;

  let adminId: string;
  let memberId: string;
  const actor = () => ({ id: adminId, isAdmin: true });
  const member = () => ({ id: memberId, isAdmin: false });

  const signIn = async (id: string, isAdmin: boolean) => {
    session.user = { ...users.toAppUser((await users.getUserById(id))!), isAdmin };
  };
  const upload = (bytes: Uint8Array, opts: { purpose?: string; headers?: Record<string, string> } = {}) =>
    uploadRoute.POST(
      new Request(`http://localhost/api/admin/exercise-media${opts.purpose ? `?purpose=${opts.purpose}` : ""}`, {
        method: "POST",
        body: bytes as BodyInit,
        headers: { "content-type": "application/octet-stream", ...SAME_ORIGIN, ...opts.headers },
      }),
    );
  const uploadOk = async (bytes: Uint8Array, purpose?: string) => {
    const res = await upload(bytes, { purpose });
    expect(res.status).toBe(200);
    return (await res.json()) as { id: string; kind: string; url: string };
  };
  const serve = (mediaId: string, headers: Record<string, string> = {}) =>
    serveRoute.GET(new Request(`http://localhost/api/media/${mediaId}`, { headers }), { params: Promise.resolve({ mediaId }) });
  const defaultCategory = async (muscle: (typeof MUSCLE_GROUPS)[number]) => (await categories.defaultCategoryId(muscle))!;
  const form = async (overrides: Record<string, unknown> = {}) => ({
    name: "Press Landmine",
    categoryId: await defaultCategory("chest"),
    type: "strength",
    equipment: "Barra",
    repMin: 8,
    repMax: 12,
    targetSets: 3,
    incrementKg: 2.5,
    notes: "",
    instructions: ["Apoya la barra en la esquina.", "Empuja hacia arriba."],
    tips: [],
    commonMistakes: [],
    mediaId: null,
    posterMediaId: null,
    ...overrides,
  });
  const row = async (id: string) => (await db.select().from(schema.exercises).where(eq(schema.exercises.id, id)))[0]!;
  const auditActions = async () => (await db.select({ action: schema.adminAuditLog.action }).from(schema.adminAuditLog)).map((r) => r.action);

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    mediaDir = await mkdtemp(path.join(tmpdir(), "jamgym-media-test-"));
    process.env.MEDIA_DIR = mediaDir;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    schema = await import("@/db/schema");
    users = await import("@/server/users/service");
    admin = await import("@/server/exercises/admin");
    categories = await import("@/server/exercises/categories");
    media = await import("@/server/exercises/media");
    exerciseService = await import("@/server/exercises/service");
    editor = await import("@/server/routines/editor");
    seedModule = await import("@/db/seed");
    uploadRoute = await import("@/app/api/admin/exercise-media/route");
    serveRoute = await import("@/app/api/media/[mediaId]/route");
  });

  afterAll(async () => {
    delete process.env.MEDIA_DIR;
    await rm(mediaDir, { recursive: true, force: true }).catch(() => undefined);
    await closeDb?.();
  });

  beforeEach(async () => {
    session.user = null;
    media.mediaUploadLimiter.reset();
    await truncateTables();
    // Truncating exercise_media leaves its files: empty the folder too.
    for (const name of await readdir(mediaDir)) await rm(path.join(mediaDir, name), { force: true });
    // Categories survive truncation (no foreign key to users): back to the nine defaults.
    await db.delete(schema.exerciseCategories).where(eq(schema.exerciseCategories.isDefault, false));
    for (const [index, muscle] of MUSCLE_GROUPS.entries()) {
      await db
        .update(schema.exerciseCategories)
        .set({ name: MUSCLE_GROUP_LABELS[muscle], sortOrder: index, archivedAt: null })
        .where(and(eq(schema.exerciseCategories.isDefault, true), eq(schema.exerciseCategories.muscleGroup, muscle)));
    }
    adminId = await createTestUser("admin@example.com", "admin");
    memberId = await createTestUser("socio@example.com", "socio");
  });

  it("migration: the nine default categories in the app's order", async () => {
    const list = await categories.listCategories();
    expect(list.map((c) => [c.muscleGroup, c.name, c.isDefault])).toEqual(MUSCLE_GROUPS.map((m) => [m, MUSCLE_GROUP_LABELS[m], true]));
  });

  it("only admins change the library (services and the upload route)", async () => {
    await expect(admin.createLibraryExercise(member(), await form())).rejects.toThrow(/Solo un administrador/);
    await expect(admin.listLibraryExercisesForAdmin(member())).rejects.toThrow(/Solo un administrador/);
    await expect(categories.createCategory(member(), { name: "Funcional", muscleGroup: "core" })).rejects.toThrow(/Solo un administrador/);
    await expect(categories.archiveCategory(member(), await defaultCategory("chest"))).rejects.toThrow(/Solo un administrador/);
    await expect(media.saveExerciseMediaUpload(member(), null)).rejects.toMatchObject({ code: "forbidden" });

    expect((await upload(await jpeg(1, 2, 3))).status).toBe(401);
    await signIn(memberId, false);
    expect((await upload(await jpeg(1, 2, 3))).status).toBe(403);
    await signIn(adminId, true);
    expect((await upload(await jpeg(1, 2, 3), { headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
    expect(await auditActions()).toEqual([]);
  });

  it("create: unique slug, manual, owner NULL, category sets the muscle group; duplicate names refused", async () => {
    const functional = await categories.createCategory(actor(), { name: "Funcional", muscleGroup: "core" });
    const created = await admin.createLibraryExercise(actor(), await form({ name: "Press Landmine", categoryId: functional.id }));
    expect(created).toMatchObject({ ownerUserId: null, createdBy: "manual", slug: "press-landmine", categoryId: functional.id, muscleGroup: "core" });
    expect(created.adminEditedAt).toBeInstanceOf(Date);
    expect(created.instructions).toEqual(["Apoya la barra en la esquina.", "Empuja hacia arriba."]);

    await expect(admin.createLibraryExercise(actor(), await form({ name: "press landmine" }))).rejects.toThrow(/Ya hay un ejercicio con ese nombre/);
    // Same slug, different name: a numbered slug.
    const second = await admin.createLibraryExercise(actor(), await form({ name: "Press-Landmine" }));
    expect(second.slug).toBe("press-landmine-2");

    // Cardio needs a cardio category (and strength never goes in one); cardio rows get the cardio prescription.
    await expect(admin.createLibraryExercise(actor(), await form({ name: "Bici de aire", type: "cardio" }))).rejects.toThrow(/cardio/);
    await expect(admin.createLibraryExercise(actor(), await form({ name: "Press cardio", categoryId: await defaultCategory("cardio") }))).rejects.toThrow(
      /fuerza no va en una categoría de cardio/,
    );
    const bike = await admin.createLibraryExercise(actor(), await form({ name: "Bici de aire", type: "cardio", categoryId: await defaultCategory("cardio") }));
    expect(bike).toMatchObject({ muscleGroup: "cardio", cardioType: "bike", repMin: 1, repMax: 1, targetSets: 1, incrementKg: 0 });
    expect(await auditActions()).toEqual(["category_create", "exercise_create", "exercise_create", "exercise_create"]);
  });

  it("edit: the slug never changes, cleared lists stay [], and the type is locked once logged", async () => {
    const created = await admin.createLibraryExercise(actor(), await form());
    const renamed = await admin.updateLibraryExercise(actor(), created.id, await form({ name: "Press Landmine a una mano", instructions: [], tips: ["Aprieta el core."] }));
    expect(renamed).toMatchObject({ name: "Press Landmine a una mano", slug: "press-landmine", instructions: [], tips: ["Aprieta el core."] });

    // Not logged yet: the type may change (to a cardio category).
    const cardioId = await defaultCategory("cardio");
    await admin.updateLibraryExercise(actor(), created.id, await form({ type: "cardio", categoryId: cardioId }));
    expect((await row(created.id)).type).toBe("cardio");
    await admin.updateLibraryExercise(actor(), created.id, await form());

    const [workout] = await db.insert(schema.workouts).values({ userId: memberId, performedOn: "2026-12-01" }).returning();
    await db.insert(schema.strengthSets).values({ workoutId: workout!.id, exerciseId: created.id, setNumber: 1, weightKg: 20, reps: 8 });
    const detail = await admin.getLibraryExerciseForAdmin(actor(), created.id);
    expect(detail.hasLogs).toBe(true);
    await expect(admin.updateLibraryExercise(actor(), created.id, await form({ type: "cardio", categoryId: cardioId }))).rejects.toThrow(admin.TYPE_LOCKED);
    // Everything else still saves.
    await admin.updateLibraryExercise(actor(), created.id, await form({ equipment: "Mina" }));
    expect((await row(created.id)).equipment).toBe("Mina");

    // Google Health sync imports into this slug: its type and cardio type stay as they are.
    const cardioForm = (overrides: Record<string, unknown> = {}) => form({ name: "Elíptica", type: "cardio", categoryId: cardioId, cardioType: "elliptical", ...overrides });
    const elliptical = await admin.createLibraryExercise(actor(), await cardioForm());
    expect(elliptical.slug).toBe("eliptica");
    expect((await admin.getLibraryExerciseForAdmin(actor(), elliptical.id)).syncLocked).toBe(true);
    await expect(admin.updateLibraryExercise(actor(), elliptical.id, await form({ name: "Elíptica" }))).rejects.toThrow(admin.SYNC_LOCKED);
    const synced = await admin.updateLibraryExercise(actor(), elliptical.id, await cardioForm({ cardioType: "treadmill", equipment: "Máquina" }));
    expect(synced).toMatchObject({ type: "cardio", cardioType: "elliptical", equipment: "Máquina" });

    // Members' own exercises are not library rows.
    const { exercise: own } = await exerciseService.createExercise(memberId, { name: "Mi press", type: "strength", muscleGroup: "chest" });
    await expect(admin.updateLibraryExercise(actor(), own.id, await form({ name: "Otro" }))).rejects.toThrow(/No encontré/);
  });

  it("archive → hidden from lists and pickers, routines and history keep working; restore brings it back", async () => {
    const created = await admin.createLibraryExercise(actor(), await form());
    await db.insert(schema.routines).values({
      userId: memberId,
      name: "Rutina",
      active: true,
      days: [{ dayOfWeek: 1, title: "Pecho", exercises: [{ exerciseId: created.id, sets: 3, repMin: 8, repMax: 12 }] }],
    });
    expect((await admin.getLibraryExerciseForAdmin(actor(), created.id)).activeRoutines).toBe(1);

    await admin.archiveLibraryExercise(actor(), created.id);
    expect((await exerciseService.listExerciseCatalog(memberId)).map((e) => e.id)).not.toContain(created.id);
    expect((await editor.getExercisePickerData(memberId)).catalog.map((e) => e.id)).not.toContain(created.id);
    expect((await editor.getLibraryPickerCatalog()).map((e) => e.id)).not.toContain(created.id);
    expect(await exerciseService.getExercise(memberId, created.id)).not.toBeNull();
    expect((await admin.listLibraryExercisesForAdmin(actor(), { archived: true })).map((e) => e.id)).toEqual([created.id]);
    // A member creating the same name gets their own exercise, not the archived library one.
    const mine = await exerciseService.createExercise(memberId, { name: "Press Landmine", type: "strength", muscleGroup: "chest" });
    expect(mine).toMatchObject({ alreadyExisted: false, exercise: { ownerUserId: memberId, slug: "press-landmine" } });

    await admin.restoreLibraryExercise(actor(), created.id);
    expect((await exerciseService.listExerciseCatalog(memberId)).map((e) => e.id)).toContain(created.id);
    expect(await auditActions()).toEqual(["exercise_create", "exercise_archive", "exercise_restore"]);
  });

  it("categories: create, duplicate names, rename, reorder, and the archive rules", async () => {
    const functional = await categories.createCategory(actor(), { name: " Funcional ", muscleGroup: "core" });
    expect(functional).toMatchObject({ name: "Funcional", sortOrder: MUSCLE_GROUPS.length, isDefault: false });
    await expect(categories.createCategory(actor(), { name: "funcional", muscleGroup: "legs" })).rejects.toThrow(categories.DUPLICATE_CATEGORY);
    await expect(categories.renameCategory(actor(), { id: functional.id, name: "PECHO" })).rejects.toThrow(categories.DUPLICATE_CATEGORY);

    // Defaults can be renamed, never archived.
    const chestId = await defaultCategory("chest");
    await categories.renameCategory(actor(), { id: chestId, name: "Pectorales" });
    expect((await categories.getCategory(chestId))?.name).toBe("Pectorales");
    await expect(categories.archiveCategory(actor(), chestId)).rejects.toThrow(/base no se pueden eliminar/);

    await categories.moveCategory(actor(), functional.id, "up");
    const order = (await categories.listCategories()).map((c) => c.id);
    expect(order.indexOf(functional.id)).toBe(MUSCLE_GROUPS.length - 1);
    expect(order.at(-1)).toBe(await defaultCategory("cardio"));

    // In use: archiving says how many exercises to move first.
    const exercise = await admin.createLibraryExercise(actor(), await form({ categoryId: functional.id }));
    await expect(categories.archiveCategory(actor(), functional.id)).rejects.toThrow(/Hay 1 ejercicio/);
    const counts = await categories.listCategoriesForAdmin(actor());
    expect(counts.find((c) => c.id === functional.id)?.exerciseCount).toBe(1);

    // Archived exercises do not block it; restoring one moves it to its muscle group's default.
    await admin.archiveLibraryExercise(actor(), exercise.id);
    await categories.archiveCategory(actor(), functional.id);
    expect((await categories.listCategories()).map((c) => c.id)).not.toContain(functional.id);
    await admin.restoreLibraryExercise(actor(), exercise.id);
    expect((await row(exercise.id)).categoryId).toBe(await defaultCategory("core"));
    // The name is free again once archived.
    await categories.createCategory(actor(), { name: "Funcional", muscleGroup: "core" });
  });

  it("the seed assigns default categories and never backfills rows edited by an admin", async () => {
    await seedModule.seed();
    const missing = await db.select({ id: schema.exercises.id }).from(schema.exercises).where(and(isNull(schema.exercises.ownerUserId), isNull(schema.exercises.categoryId)));
    expect(missing).toEqual([]);

    const bySlug = async (slug: string) => (await db.select().from(schema.exercises).where(and(eq(schema.exercises.slug, slug), isNull(schema.exercises.ownerUserId))))[0]!;
    const bench = await bySlug("press-de-banca");
    const squat = await bySlug("sentadilla");
    await admin.updateLibraryExercise(actor(), bench.id, await form({ name: "Press de banca", instructions: [], tips: [] }));
    // Both lose their guide fields; only the untouched one is refilled.
    for (const id of [bench.id, squat.id]) {
      await db.update(schema.exercises).set({ guideRef: null, guideImages: null, commonMistakes: null }).where(eq(schema.exercises.id, id));
    }
    await seedModule.seed();
    expect(await bySlug("press-de-banca")).toMatchObject({ instructions: [], tips: [], guideRef: null, guideImages: null, commonMistakes: null });
    const refilled = await bySlug("sentadilla");
    expect(refilled.guideImages?.length).toBeGreaterThan(0);
    expect(refilled.commonMistakes?.length).toBeGreaterThan(0);
  });

  it("uploads: photos re-encoded to WebP ≤ 1600 px, GIFs and videos kept; refusals with the right status", async () => {
    await signIn(adminId, true);
    const photo = await uploadOk(await jpeg(200, 30, 30));
    expect(photo).toMatchObject({ kind: "image", url: `/api/media/${photo.id}` });
    const served = await serve(photo.id);
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("image/webp");
    const meta = await sharp(Buffer.from(await served.arrayBuffer())).metadata();
    expect(meta).toMatchObject({ format: "webp", width: 1600, height: 800 });
    expect(meta.exif).toBeUndefined();

    const animation = await gif();
    const storedGif = await uploadOk(animation);
    expect(storedGif.kind).toBe("gif");
    expect(Buffer.from(await (await serve(storedGif.id)).arrayBuffer()).equals(Buffer.from(animation))).toBe(true);

    const video = fakeMp4();
    const storedVideo = await uploadOk(video);
    expect(storedVideo.kind).toBe("video");
    expect(Buffer.from(await (await serve(storedVideo.id)).arrayBuffer()).equals(Buffer.from(video))).toBe(true);

    // A phone recording's location (udta / ©xyz) never reaches the public file; nothing else moves.
    const located = fakeMp4(4096, "+12.0464-077.0428/");
    const scrubbed = await uploadOk(located);
    const scrubbedBytes = Buffer.from(await (await serve(scrubbed.id)).arrayBuffer());
    expect(scrubbedBytes).toHaveLength(located.byteLength);
    expect(scrubbedBytes.includes("+12.0464")).toBe(false);
    expect(scrubbedBytes.includes("udta")).toBe(false);
    expect(scrubbedBytes.subarray(200).equals(Buffer.from(located.subarray(200)))).toBe(true);
    // An MP4 whose boxes cannot be walked (no moov, a box overflowing the file) is refused.
    const broken = new Uint8Array(256);
    broken.set([...box("ftyp", ascii("isom"), [0, 0, 2, 0]), 0, 0, 0x10, 0, ...ascii("mdat")]);
    expect((await upload(broken)).status).toBe(422);
    const fullVideo = await serve(storedVideo.id);
    expect(Object.fromEntries(fullVideo.headers)).toMatchObject({
      "content-type": "video/mp4",
      "accept-ranges": "bytes",
      "content-length": String(video.byteLength),
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
      "cross-origin-resource-policy": "same-origin",
    });

    // A video is never a cover; SVG, empty and unreadable files are refused.
    const videoCover = await upload(video, { purpose: "poster" });
    expect(videoCover.status).toBe(415);
    expect(((await videoCover.json()) as { message: string }).message).toMatch(/La portada tiene que ser una foto/);
    expect((await upload(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>"))).status).toBe(415);
    expect((await upload(new Uint8Array(0))).status).toBe(400);
    const brokenJpeg = new Uint8Array(64).fill(7);
    brokenJpeg.set([0xff, 0xd8, 0xff, 0xe0]);
    expect((await upload(brokenJpeg)).status).toBe(422);

    // Limits: declared size over 100 MB, and a GIF over 15 MB while streaming.
    expect((await upload(await gif(), { headers: { "content-length": String(101 * 1024 * 1024) } })).status).toBe(413);
    const bigGif = new Uint8Array(15 * 1024 * 1024 + 10);
    bigGif.set([..."GIF89a"].map((c) => c.charCodeAt(0)));
    const tooBig = await upload(bigGif);
    expect(tooBig.status).toBe(413);
    expect(((await tooBig.json()) as { message: string }).message).toMatch(/15 MB/);
    // A GIF wider than phones can afford to decode.
    const wideGif = new Uint8Array(await sharp({ create: { width: 2100, height: 4, channels: 3, background: { r: 1, g: 1, b: 1 } } }).gif().toBuffer());
    expect((await upload(wideGif)).status).toBe(413);

    // Only the stored files remain (no temp files left behind).
    expect((await readdir(mediaDir)).sort()).toEqual([`${photo.id}.webp`, `${storedGif.id}.gif`, `${storedVideo.id}.mp4`, `${scrubbed.id}.mp4`].sort());
  });

  it("serving: Range 206 and 416, ETag 304, unknown or malformed ids 404", async () => {
    await signIn(adminId, true);
    const video = fakeMp4(1000);
    const { id } = await uploadOk(video);

    const partial = await serve(id, { range: "bytes=0-3" });
    expect(partial.status).toBe(206);
    expect(partial.headers.get("content-range")).toBe("bytes 0-3/1000");
    expect(partial.headers.get("content-length")).toBe("4");
    expect([...new Uint8Array(await partial.arrayBuffer())]).toEqual([...video.subarray(0, 4)]);

    const tail = await serve(id, { range: "bytes=990-" });
    expect(tail.status).toBe(206);
    expect(new Uint8Array(await tail.arrayBuffer())).toHaveLength(10);

    const unsatisfiable = await serve(id, { range: "bytes=5000-" });
    expect(unsatisfiable.status).toBe(416);
    expect(unsatisfiable.headers.get("content-range")).toBe("bytes */1000");

    expect((await serve(id, { "if-none-match": `"${id}"` })).status).toBe(304);
    expect((await serve("00000000-0000-4000-8000-000000000000")).status).toBe(404);
    expect((await serve("..%2F..%2Fetc%2Fpasswd")).status).toBe(404);
    expect((await serve("../../package.json")).status).toBe(404);

    // A row whose file is gone is a 404, never an error.
    await rm(path.join(mediaDir, `${id}.mp4`));
    expect((await serve(id)).status).toBe(404);
  });

  it("custom media shows everywhere and replaced or abandoned uploads are cleaned up", async () => {
    await signIn(adminId, true);
    const created = await admin.createLibraryExercise(actor(), await form());
    const first = await uploadOk(await jpeg(10, 200, 10, 300, 300));
    await admin.updateLibraryExercise(actor(), created.id, await form({ mediaId: first.id }));
    expect((await exerciseService.listExerciseCatalog(memberId)).find((e) => e.id === created.id)?.thumbnail).toBe(first.url);
    expect((await editor.getExercisePickerData(memberId)).catalog.find((e) => e.id === created.id)?.thumbnail).toBe(first.url);
    expect((await admin.getLibraryExerciseForAdmin(actor(), created.id)).display).toEqual({ source: "custom", kind: "image", url: first.url });

    // A video with a cover: the thumbnail is the cover; a video is never a cover.
    const video = await uploadOk(fakeMp4());
    const cover = await uploadOk(await jpeg(1, 1, 200, 200, 200), "poster");
    await expect(admin.updateLibraryExercise(actor(), created.id, await form({ mediaId: "00000000-0000-4000-8000-000000000000" }))).rejects.toThrow(/Súbelo de nuevo/);
    await admin.updateLibraryExercise(actor(), created.id, await form({ mediaId: video.id, posterMediaId: cover.id }));
    expect((await exerciseService.listExerciseCatalog(memberId)).find((e) => e.id === created.id)?.thumbnail).toBe(cover.url);
    // The database itself refuses to delete a demo an exercise uses (ON DELETE RESTRICT).
    await expect(db.delete(schema.exerciseMedia).where(eq(schema.exerciseMedia.id, cover.id))).rejects.toThrow();

    // The replaced photo is no longer used: its row and file are gone.
    expect(await media.getStoredMedia(first.id)).toBeNull();
    expect(await readdir(mediaDir)).not.toContain(`${first.id}.webp`);

    // "Quitar": back to the generic illustration; both files go.
    await admin.updateLibraryExercise(actor(), created.id, await form({ mediaId: null }));
    expect((await row(created.id)).mediaId).toBeNull();
    expect(await media.getStoredMedia(video.id)).toBeNull();
    expect(await media.getStoredMedia(cover.id)).toBeNull();

    // An upload nobody saved, and a temp file an interrupted upload left, are removed after a day, not before.
    const abandoned = await uploadOk(await gif());
    const leftover = path.join(mediaDir, ".upload-00000000-0000-4000-8000-000000000000.tmp");
    await writeFile(leftover, "partial");
    expect(await media.cleanupOrphanMedia(new Date())).toBe(0);
    expect(await readdir(mediaDir)).toContain(path.basename(leftover));
    expect(await media.cleanupOrphanMedia(new Date(Date.now() + 25 * 60 * 60_000))).toBe(1);
    expect(await media.getStoredMedia(abandoned.id)).toBeNull();
    expect(await readdir(mediaDir)).toEqual([]);
  });
});
