CREATE TABLE "user_avatars" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"public_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"bytes" "bytea" NOT NULL,
	"content_type" text DEFAULT 'image/webp' NOT NULL,
	"byte_size" integer NOT NULL,
	"size" smallint NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_avatars_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "user_avatars_content_type" CHECK ("user_avatars"."content_type" = 'image/webp'),
	CONSTRAINT "user_avatars_byte_size" CHECK ("user_avatars"."byte_size" between 1 and 1048576 and "user_avatars"."byte_size" = octet_length("user_avatars"."bytes")),
	CONSTRAINT "user_avatars_size" CHECK ("user_avatars"."size" between 1 and 512),
	CONSTRAINT "user_avatars_version" CHECK ("user_avatars"."version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "user_avatars" ADD CONSTRAINT "user_avatars_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;