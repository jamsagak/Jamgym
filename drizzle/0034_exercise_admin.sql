-- Exercise admin panel: uploaded demos and library categories. Additive and idempotent.
-- exercise_media: photos, GIFs and videos admins upload as exercise demos. The bytes live as
--   files on the media disk (MEDIA_DIR); the row keeps the server-generated file name, type and size.
-- exercise_categories: how the library is grouped. Each category has a base muscle_group (the
--   stats / XP key). The nine defaults (one per muscle group, in the app's order) are seeded here
--   and are the fallback of exercises without a category; they are never archived.
-- exercises: category_id (library rows are backfilled with the default of their muscle group),
--   media_id / poster_media_id (custom demo, optional video cover) and admin_edited_at (the seed
--   never backfills guide fields of rows edited in the admin panel).
-- admin_audit_log.action is plain text (no check constraint): the new exercise_* / category_*
--   actions need no schema change.
CREATE TABLE IF NOT EXISTS "exercise_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"muscle_group" "muscle_group" NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "exercise_media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"mime" text NOT NULL,
	"bytes" integer NOT NULL,
	"file_name" text NOT NULL,
	"width" integer,
	"height" integer,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exercise_media_kind" CHECK ("exercise_media"."kind" in ('image', 'gif', 'video'))
);
--> statement-breakpoint
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "category_id" uuid;--> statement-breakpoint
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "media_id" uuid;--> statement-breakpoint
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "poster_media_id" uuid;--> statement-breakpoint
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "admin_edited_at" timestamp with time zone;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "exercise_media" ADD CONSTRAINT "exercise_media_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "exercise_categories_name_idx" ON "exercise_categories" USING btree (lower("name")) WHERE "exercise_categories"."archived_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "exercise_categories_default_idx" ON "exercise_categories" USING btree ("muscle_group") WHERE "exercise_categories"."is_default";--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "exercise_media_file_name_idx" ON "exercise_media" USING btree ("file_name");--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "exercises" ADD CONSTRAINT "exercises_category_id_exercise_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."exercise_categories"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
-- Demos an exercise points at can never be deleted (RESTRICT): the orphan cleanup's
-- "no exercise uses it" check cannot see a concurrent, not yet committed save, so the database
-- refuses the delete instead of silently clearing that exercise's new demo.
DO $$ BEGIN
 ALTER TABLE "exercises" ADD CONSTRAINT "exercises_media_id_exercise_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."exercise_media"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "exercises" ADD CONSTRAINT "exercises_poster_media_id_exercise_media_id_fk" FOREIGN KEY ("poster_media_id") REFERENCES "public"."exercise_media"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
-- The nine default categories (MUSCLE_GROUPS order, MUSCLE_GROUP_LABELS names). A default that
-- already exists (re-run, or renamed by an admin) is left as it is.
INSERT INTO "exercise_categories" ("name", "muscle_group", "sort_order", "is_default")
SELECT d.name, d.muscle_group::"muscle_group", d.sort_order, true
FROM (VALUES
	('Pecho', 'chest', 0),
	('Espalda', 'back', 1),
	('Hombros', 'shoulders', 2),
	('Bíceps', 'biceps', 3),
	('Tríceps', 'triceps', 4),
	('Piernas', 'legs', 5),
	('Glúteos', 'glutes', 6),
	('Core', 'core', 7),
	('Cardio', 'cardio', 8)
) AS d(name, muscle_group, sort_order)
WHERE NOT EXISTS (
	SELECT 1 FROM "exercise_categories" c WHERE c."is_default" AND c."muscle_group" = d.muscle_group::"muscle_group"
);
--> statement-breakpoint
-- Library exercises start in the default category of their muscle group.
UPDATE "exercises" e
SET "category_id" = c."id"
FROM "exercise_categories" c
WHERE c."is_default"
	AND c."muscle_group" = e."muscle_group"
	AND e."owner_user_id" IS NULL
	AND e."category_id" IS NULL;
