CREATE TABLE "pending_trainer_routines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tnt_member_id" text NOT NULL,
	"trainer_user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"days" jsonb NOT NULL,
	"template_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"delivered_at" timestamp with time zone,
	"delivered_routine_id" uuid
);
--> statement-breakpoint
CREATE TABLE "tnt_identity_checks" (
	"email" text PRIMARY KEY NOT NULL,
	"member_id" text,
	"member_active" boolean DEFAULT false NOT NULL,
	"staff_id" text,
	"staff_active" boolean DEFAULT false NOT NULL,
	"staff_role" text,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tnt_link_challenges" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"challenge_id" text NOT NULL,
	"member_code" text NOT NULL,
	"masked_destination" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tnt_member_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"tnt_member_id" text NOT NULL,
	"member_code" text NOT NULL,
	"method" text NOT NULL,
	"linked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "tnt_membership_cache" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"tnt_member_id" text NOT NULL,
	"summary" jsonb NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	"last_error_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "trainer_audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trainer_user_id" uuid NOT NULL,
	"tnt_staff_id" text,
	"member_user_id" uuid,
	"tnt_member_id" text NOT NULL,
	"action" text NOT NULL,
	"routine_id" uuid,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip" text,
	"user_agent" text
);
--> statement-breakpoint
CREATE TABLE "trainer_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trainer_user_id" uuid NOT NULL,
	"tnt_member_id" text NOT NULL,
	"member_code" text NOT NULL,
	"display_name" text NOT NULL,
	"home_gym_name" text,
	"membership_active" boolean DEFAULT false NOT NULL,
	"verified_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trainer_profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"tnt_staff_id" text,
	"gym_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"external" boolean DEFAULT false NOT NULL,
	"display_name" text,
	"source" text NOT NULL,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"verified_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "trainer_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"level" "experience" DEFAULT 'beginner' NOT NULL,
	"goal" "goal" DEFAULT 'general' NOT NULL,
	"days" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"shared" boolean DEFAULT false NOT NULL,
	"shared_gym_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "source" text DEFAULT 'user' NOT NULL;--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "status" text DEFAULT 'accepted' NOT NULL;--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "assigned_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "template_id" uuid;--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "responded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "coach_access" text DEFAULT 'enabled' NOT NULL;--> statement-breakpoint
ALTER TABLE "pending_trainer_routines" ADD CONSTRAINT "pending_trainer_routines_trainer_user_id_users_id_fk" FOREIGN KEY ("trainer_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pending_trainer_routines" ADD CONSTRAINT "pending_trainer_routines_delivered_routine_id_routines_id_fk" FOREIGN KEY ("delivered_routine_id") REFERENCES "public"."routines"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tnt_link_challenges" ADD CONSTRAINT "tnt_link_challenges_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tnt_member_links" ADD CONSTRAINT "tnt_member_links_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tnt_membership_cache" ADD CONSTRAINT "tnt_membership_cache_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trainer_members" ADD CONSTRAINT "trainer_members_trainer_user_id_users_id_fk" FOREIGN KEY ("trainer_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trainer_profiles" ADD CONSTRAINT "trainer_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trainer_templates" ADD CONSTRAINT "trainer_templates_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pending_trainer_routines_member_idx" ON "pending_trainer_routines" USING btree ("tnt_member_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tnt_member_links_user_active_idx" ON "tnt_member_links" USING btree ("user_id") WHERE "tnt_member_links"."revoked_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "tnt_member_links_member_active_idx" ON "tnt_member_links" USING btree ("tnt_member_id") WHERE "tnt_member_links"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "trainer_audit_log_member_idx" ON "trainer_audit_log" USING btree ("tnt_member_id","at");--> statement-breakpoint
CREATE INDEX "trainer_audit_log_trainer_idx" ON "trainer_audit_log" USING btree ("trainer_user_id","at");--> statement-breakpoint
CREATE UNIQUE INDEX "trainer_members_pair_idx" ON "trainer_members" USING btree ("trainer_user_id","tnt_member_id");--> statement-breakpoint
CREATE INDEX "trainer_templates_owner_idx" ON "trainer_templates" USING btree ("owner_user_id");--> statement-breakpoint
ALTER TABLE "routines" ADD CONSTRAINT "routines_assigned_by_user_id_users_id_fk" FOREIGN KEY ("assigned_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Coach entitlement: people whose coach an admin switched off keep it off.
UPDATE "users" SET "coach_access" = 'disabled' WHERE "coach_disabled" = true;--> statement-breakpoint
-- trainer_audit_log is append-only: rows can be inserted, never changed or deleted.
CREATE OR REPLACE FUNCTION "trainer_audit_log_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'trainer_audit_log is append-only';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "trainer_audit_log_no_update_delete" BEFORE UPDATE OR DELETE ON "trainer_audit_log" FOR EACH ROW EXECUTE FUNCTION "trainer_audit_log_append_only"();
