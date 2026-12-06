CREATE TABLE "accounts" (
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"provider" text NOT NULL,
	"provider_account_id" text NOT NULL,
	"refresh_token" text,
	"access_token" text,
	"expires_at" integer,
	"token_type" text,
	"scope" text,
	"id_token" text,
	"session_state" text,
	CONSTRAINT "accounts_provider_provider_account_id_pk" PRIMARY KEY("provider","provider_account_id")
);
--> statement-breakpoint
CREATE TABLE "invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"invited_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"accepted_at" timestamp with time zone,
	CONSTRAINT "invites_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "oauth_tokens" (
	"user_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"scope" text DEFAULT '' NOT NULL,
	"access_token_enc" text,
	"refresh_token_enc" text,
	"expires_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "oauth_tokens_user_id_provider_pk" PRIMARY KEY("user_id","provider")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"session_token" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text,
	"email" text,
	"email_verified" timestamp with time zone,
	"image" text,
	"is_owner" boolean DEFAULT false NOT NULL,
	"coach_disabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification_tokens" (
	"identifier" text NOT NULL,
	"token" text NOT NULL,
	"expires" timestamp with time zone NOT NULL,
	CONSTRAINT "verification_tokens_identifier_token_pk" PRIMARY KEY("identifier","token")
);
--> statement-breakpoint
ALTER TABLE "achievements" DROP CONSTRAINT "achievements_code_unique";--> statement-breakpoint
ALTER TABLE "exercises" DROP CONSTRAINT "exercises_slug_unique";--> statement-breakpoint
DROP INDEX "routines_one_active_idx";--> statement-breakpoint
ALTER TABLE "achievements" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "athlete_profile" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "exercises" ADD COLUMN "owner_user_id" uuid;--> statement-breakpoint
-- Multi-user backfill: one "owner" user receives every existing row (the data of the
-- single-user era). Idempotent: it only creates the owner if none exists and only
-- touches rows that have no user yet. The first ADMIN_EMAILS Google sign-in claims
-- this user (src/server/users/service.ts), so the owner keeps all the data.
INSERT INTO "users" ("is_owner") SELECT true WHERE NOT EXISTS (SELECT 1 FROM "users" WHERE "is_owner");--> statement-breakpoint
-- athlete_profile used to be a single-row table read as "oldest updated_at first".
-- If duplicates exist, the row the app was reading goes to the owner and the others
-- are moved (not deleted) to athlete_profile_unassigned.
DO $$
DECLARE keeper uuid;
BEGIN
  IF (SELECT count(*) FROM "athlete_profile" WHERE "user_id" IS NULL) > 1 THEN
    SELECT "id" INTO keeper FROM "athlete_profile" WHERE "user_id" IS NULL ORDER BY "updated_at", "id" LIMIT 1;
    CREATE TABLE IF NOT EXISTS "athlete_profile_unassigned" AS SELECT * FROM "athlete_profile" WITH NO DATA;
    INSERT INTO "athlete_profile_unassigned" SELECT * FROM "athlete_profile" WHERE "user_id" IS NULL AND "id" <> keeper;
    DELETE FROM "athlete_profile" WHERE "user_id" IS NULL AND "id" <> keeper;
  END IF;
END $$;--> statement-breakpoint
UPDATE "athlete_profile" SET "user_id" = (SELECT "id" FROM "users" WHERE "is_owner") WHERE "user_id" IS NULL;--> statement-breakpoint
UPDATE "workouts" SET "user_id" = (SELECT "id" FROM "users" WHERE "is_owner") WHERE "user_id" IS NULL;--> statement-breakpoint
UPDATE "routines" SET "user_id" = (SELECT "id" FROM "users" WHERE "is_owner") WHERE "user_id" IS NULL;--> statement-breakpoint
UPDATE "achievements" SET "user_id" = (SELECT "id" FROM "users" WHERE "is_owner") WHERE "user_id" IS NULL;--> statement-breakpoint
UPDATE "chat_messages" SET "user_id" = (SELECT "id" FROM "users" WHERE "is_owner") WHERE "user_id" IS NULL;--> statement-breakpoint
-- Exercises the athlete or the coach created become the owner's; the seed catalog stays global.
UPDATE "exercises" SET "owner_user_id" = (SELECT "id" FROM "users" WHERE "is_owner") WHERE "owner_user_id" IS NULL AND "created_by" <> 'seed';--> statement-breakpoint
ALTER TABLE "achievements" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "athlete_profile" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_messages" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "routines" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "workouts" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_invited_by_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_tokens" ADD CONSTRAINT "oauth_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "accounts_user_idx" ON "accounts" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_one_owner_idx" ON "users" USING btree ("is_owner") WHERE "users"."is_owner";--> statement-breakpoint
ALTER TABLE "achievements" ADD CONSTRAINT "achievements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "athlete_profile" ADD CONSTRAINT "athlete_profile_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exercises" ADD CONSTRAINT "exercises_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "routines" ADD CONSTRAINT "routines_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workouts" ADD CONSTRAINT "workouts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "achievements_user_code_idx" ON "achievements" USING btree ("user_id","code");--> statement-breakpoint
CREATE INDEX "chat_messages_user_created_idx" ON "chat_messages" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "exercises_global_slug_idx" ON "exercises" USING btree ("slug") WHERE "exercises"."owner_user_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "exercises_owner_slug_idx" ON "exercises" USING btree ("owner_user_id","slug") WHERE "exercises"."owner_user_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "routines_user_active_idx" ON "routines" USING btree ("user_id") WHERE "routines"."active";--> statement-breakpoint
CREATE INDEX "workouts_user_date_idx" ON "workouts" USING btree ("user_id","performed_on");--> statement-breakpoint
ALTER TABLE "athlete_profile" ADD CONSTRAINT "athlete_profile_user_id_unique" UNIQUE("user_id");