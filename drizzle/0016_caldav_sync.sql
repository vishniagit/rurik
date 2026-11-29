CREATE TABLE "calendar_sync" (
	"user_id" text PRIMARY KEY NOT NULL,
	"server_url" text NOT NULL,
	"username" text NOT NULL,
	"password_enc" text NOT NULL,
	"calendar_url" text,
	"calendar_name" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"last_sync_at" timestamp with time zone,
	"last_error" text,
	"last_stats" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "calendar_sync_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"event_id" uuid,
	"remote_uid" text NOT NULL,
	"remote_url" text,
	"etag" text,
	"local_hash" text,
	"origin" text NOT NULL,
	"detached" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "calendar_sync" ADD CONSTRAINT "calendar_sync_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_sync_item" ADD CONSTRAINT "calendar_sync_item_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "calendar_sync_item_uid_uq" ON "calendar_sync_item" USING btree ("user_id","remote_uid");--> statement-breakpoint
CREATE INDEX "calendar_sync_item_event_idx" ON "calendar_sync_item" USING btree ("event_id");