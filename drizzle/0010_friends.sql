CREATE TYPE "public"."friendship_status" AS ENUM('pending', 'accepted', 'declined');--> statement-breakpoint
CREATE TABLE "friendships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"requester_id" uuid NOT NULL,
	"addressee_id" uuid NOT NULL,
	"status" "friendship_status" DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"responded_at" timestamp with time zone,
	CONSTRAINT "friendships_not_self" CHECK ("friendships"."requester_id" <> "friendships"."addressee_id")
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"actor_user_id" uuid,
	"entity_id" uuid,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_blocks" (
	"blocker_id" uuid NOT NULL,
	"blocked_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_blocks_blocker_id_blocked_id_pk" PRIMARY KEY("blocker_id","blocked_id"),
	CONSTRAINT "user_blocks_not_self" CHECK ("user_blocks"."blocker_id" <> "user_blocks"."blocked_id")
);
--> statement-breakpoint
CREATE TABLE "user_privacy" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"activity_visibility" text DEFAULT 'friends' NOT NULL,
	"share_routine" boolean DEFAULT true NOT NULL,
	"share_achievements" boolean DEFAULT true NOT NULL,
	"share_workouts" boolean DEFAULT true NOT NULL,
	"share_body_weight" boolean DEFAULT false NOT NULL,
	"body_share_confirmed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "copied_from_user_id" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "username" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "username_changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "friend_invite_token" text;--> statement-breakpoint
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_requester_id_users_id_fk" FOREIGN KEY ("requester_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_addressee_id_users_id_fk" FOREIGN KEY ("addressee_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_blocks" ADD CONSTRAINT "user_blocks_blocker_id_users_id_fk" FOREIGN KEY ("blocker_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_blocks" ADD CONSTRAINT "user_blocks_blocked_id_users_id_fk" FOREIGN KEY ("blocked_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_privacy" ADD CONSTRAINT "user_privacy_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "friendships_pair_idx" ON "friendships" USING btree (least("requester_id", "addressee_id"),greatest("requester_id", "addressee_id"));--> statement-breakpoint
CREATE INDEX "friendships_addressee_idx" ON "friendships" USING btree ("addressee_id","status");--> statement-breakpoint
CREATE INDEX "friendships_requester_idx" ON "friendships" USING btree ("requester_id","status");--> statement-breakpoint
CREATE INDEX "notifications_user_created_idx" ON "notifications" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "notifications_user_unread_idx" ON "notifications" USING btree ("user_id") WHERE "notifications"."read_at" is null;--> statement-breakpoint
CREATE INDEX "user_blocks_blocked_idx" ON "user_blocks" USING btree ("blocked_id");--> statement-breakpoint
ALTER TABLE "routines" ADD CONSTRAINT "routines_copied_from_user_id_users_id_fk" FOREIGN KEY ("copied_from_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "users_username_lower_idx" ON "users" USING btree (lower("username"));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_friend_invite_token_unique" UNIQUE("friend_invite_token");--> statement-breakpoint
-- Backfill: every existing user gets a username generated from their display name
-- (accents removed, only a-z0-9, at most 15 characters + a numeric suffix when taken).
-- Never derived from the email. Without a usable name: "atleta" + 4 random digits.
-- Same rules as src/domain/username.ts (usernameBase / usernameCandidates). Idempotent:
-- only users without a username are touched.
DO $$
DECLARE
  u record;
  base text;
  candidate text;
  attempt integer;
  reserved text[] := ARRAY['admin','administrador','administrator','agregar','amigos','api','app','auth','buscar','coach','cuerpo','ejercicios','entrenador','entrenar','enlace','help','hoy','jamgym','login','logout','logros','moderador','moderator','notificaciones','null','onboarding','perfil','privacidad','root','rutina','settings','soporte','solicitudes','staff','support','system','sistema','undefined','usuario'];
BEGIN
  FOR u IN SELECT "id", "name" FROM "users" WHERE "username" IS NULL ORDER BY "created_at", "id" LOOP
    base := left(regexp_replace(translate(lower(coalesce(u."name", '')), 'áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc'), '[^a-z0-9]+', '', 'g'), 15);
    IF length(base) < 3 OR base = ANY(reserved) THEN
      base := 'atleta';
    END IF;
    attempt := 0;
    LOOP
      IF base <> 'atleta' AND attempt = 0 THEN
        candidate := base;
      ELSIF base <> 'atleta' AND attempt <= 3 THEN
        candidate := base || (attempt + 1)::text;
      ELSE
        candidate := base || (1000 + floor(random() * 9000))::integer::text;
      END IF;
      EXIT WHEN NOT EXISTS (SELECT 1 FROM "users" WHERE lower("username") = candidate);
      attempt := attempt + 1;
    END LOOP;
    UPDATE "users" SET "username" = candidate WHERE "id" = u."id";
  END LOOP;
END $$;
