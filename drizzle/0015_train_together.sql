CREATE TABLE "consistency_challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_id" uuid NOT NULL,
	"opponent_id" uuid NOT NULL,
	"weeks" smallint NOT NULL,
	"start_week" date,
	"end_week" date,
	"creator_target" smallint NOT NULL,
	"opponent_target" smallint,
	"status" text DEFAULT 'pending' NOT NULL,
	"cancelled_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"responded_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	CONSTRAINT "consistency_challenges_not_self" CHECK ("consistency_challenges"."creator_id" <> "consistency_challenges"."opponent_id"),
	CONSTRAINT "consistency_challenges_weeks" CHECK ("consistency_challenges"."weeks" in (2, 4)),
	CONSTRAINT "consistency_challenges_creator_target" CHECK ("consistency_challenges"."creator_target" between 1 and 7),
	CONSTRAINT "consistency_challenges_opponent_target" CHECK ("consistency_challenges"."opponent_target" is null or "consistency_challenges"."opponent_target" between 1 and 7),
	CONSTRAINT "consistency_challenges_status" CHECK ("consistency_challenges"."status" in ('pending', 'active', 'finished', 'declined', 'cancelled', 'expired')),
	CONSTRAINT "consistency_challenges_start_monday" CHECK ("consistency_challenges"."start_week" is null or extract(isodow from "consistency_challenges"."start_week") = 1)
);
--> statement-breakpoint
CREATE TABLE "training_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"inviter_id" uuid NOT NULL,
	"invitee_id" uuid NOT NULL,
	"session_date" date NOT NULL,
	"session_time" time NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"cancelled_by_id" uuid,
	"duo_awarded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"responded_at" timestamp with time zone,
	CONSTRAINT "training_invites_not_self" CHECK ("training_invites"."inviter_id" <> "training_invites"."invitee_id"),
	CONSTRAINT "training_invites_note_len" CHECK (char_length("training_invites"."note") <= 140),
	CONSTRAINT "training_invites_status" CHECK ("training_invites"."status" in ('pending', 'accepted', 'declined', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "consistency_challenges" ADD CONSTRAINT "consistency_challenges_creator_id_users_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consistency_challenges" ADD CONSTRAINT "consistency_challenges_opponent_id_users_id_fk" FOREIGN KEY ("opponent_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consistency_challenges" ADD CONSTRAINT "consistency_challenges_cancelled_by_id_users_id_fk" FOREIGN KEY ("cancelled_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_invites" ADD CONSTRAINT "training_invites_inviter_id_users_id_fk" FOREIGN KEY ("inviter_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_invites" ADD CONSTRAINT "training_invites_invitee_id_users_id_fk" FOREIGN KEY ("invitee_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_invites" ADD CONSTRAINT "training_invites_cancelled_by_id_users_id_fk" FOREIGN KEY ("cancelled_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "consistency_challenges_creator_idx" ON "consistency_challenges" USING btree ("creator_id","status");--> statement-breakpoint
CREATE INDEX "consistency_challenges_opponent_idx" ON "consistency_challenges" USING btree ("opponent_id","status");--> statement-breakpoint
CREATE INDEX "consistency_challenges_creator_created_idx" ON "consistency_challenges" USING btree ("creator_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "consistency_challenges_pair_live_idx" ON "consistency_challenges" USING btree (least("creator_id", "opponent_id"),greatest("creator_id", "opponent_id")) WHERE "consistency_challenges"."status" in ('pending', 'active');--> statement-breakpoint
CREATE INDEX "training_invites_invitee_idx" ON "training_invites" USING btree ("invitee_id","status","session_date");--> statement-breakpoint
CREATE INDEX "training_invites_inviter_idx" ON "training_invites" USING btree ("inviter_id","status","session_date");--> statement-breakpoint
CREATE INDEX "training_invites_inviter_created_idx" ON "training_invites" USING btree ("inviter_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "training_invites_pair_date_idx" ON "training_invites" USING btree (least("inviter_id", "invitee_id"),greatest("inviter_id", "invitee_id"),"session_date") WHERE "training_invites"."status" in ('pending', 'accepted');