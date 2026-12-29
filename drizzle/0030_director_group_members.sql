CREATE TABLE "director_group_member" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"group_key" text NOT NULL,
	"telegram_id" text NOT NULL,
	"name" text NOT NULL,
	"username" text,
	"bot" boolean DEFAULT false NOT NULL,
	"role" text DEFAULT 'member' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "director_group_message" ADD COLUMN "author_id" text;--> statement-breakpoint
ALTER TABLE "director_group_message" ADD COLUMN "items" uuid[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "director_group_member" ADD CONSTRAINT "director_group_member_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "director_group_person" ON "director_group_member" USING btree ("group_key","telegram_id");