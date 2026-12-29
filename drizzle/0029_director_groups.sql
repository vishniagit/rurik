CREATE TABLE "director_group_message" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"group_key" text NOT NULL,
	"group_id" text NOT NULL,
	"message_id" integer NOT NULL,
	"author" text NOT NULL,
	"kind" text NOT NULL,
	"text" text DEFAULT '' NOT NULL,
	"reply_to" text DEFAULT '' NOT NULL,
	"sent_at" timestamp with time zone NOT NULL,
	"edited_at" timestamp with time zone,
	"file_id" text,
	"file_name" text,
	"file_size" integer,
	"duration" integer,
	"record_id" uuid,
	"project_id" uuid,
	"turn_id" uuid,
	"sorted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "director_group_message" ADD CONSTRAINT "director_group_message_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_group_message" ADD CONSTRAINT "director_group_message_record_id_director_record_id_fk" FOREIGN KEY ("record_id") REFERENCES "public"."director_record"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_group_message" ADD CONSTRAINT "director_group_message_project_id_director_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."director_project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_group_message" ADD CONSTRAINT "director_group_message_turn_id_director_turn_id_fk" FOREIGN KEY ("turn_id") REFERENCES "public"."director_turn"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "director_group_once" ON "director_group_message" USING btree ("group_id","message_id");--> statement-breakpoint
CREATE INDEX "director_group_queue" ON "director_group_message" USING btree ("group_key","sorted_at","sent_at");