CREATE TABLE "director_chat" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"project_id" uuid,
	"name" text NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"input" text DEFAULT '' NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"counter" integer DEFAULT 0 NOT NULL,
	"topic" uuid
);
--> statement-breakpoint
CREATE TABLE "director_project" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"name" text NOT NULL,
	"goal" text DEFAULT '' NOT NULL,
	"aliases" text[] DEFAULT '{}' NOT NULL,
	"members" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"client_id" uuid,
	"deal_id" uuid
);
--> statement-breakpoint
CREATE TABLE "director_receipt" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"item_id" uuid NOT NULL,
	"turn_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"project_id" uuid,
	"task_id" uuid,
	"record_id" uuid,
	"recipient" text,
	"notice" text DEFAULT 'none' NOT NULL,
	"automatic" boolean DEFAULT false NOT NULL,
	"action" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "director_record" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"project_id" uuid,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"folder" text DEFAULT '' NOT NULL,
	"link" text,
	"version" integer DEFAULT 1 NOT NULL,
	"document_id" uuid,
	"storage_key" text,
	"size" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'confirmed' NOT NULL,
	"previous" uuid,
	"source_id" uuid,
	"dependencies" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"task_id" uuid
);
--> statement-breakpoint
CREATE TABLE "director_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"automatic" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "director_turn" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"chat_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"op" text NOT NULL,
	"revision" integer NOT NULL,
	"query" text DEFAULT '' NOT NULL,
	"answer" text DEFAULT '' NOT NULL,
	"spoken" text DEFAULT '' NOT NULL,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"snapshot" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"selected" uuid[] DEFAULT '{}' NOT NULL,
	"finished" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "director_chat" ADD CONSTRAINT "director_chat_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_chat" ADD CONSTRAINT "director_chat_project_id_director_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."director_project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_chat" ADD CONSTRAINT "director_chat_topic_director_project_id_fk" FOREIGN KEY ("topic") REFERENCES "public"."director_project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_project" ADD CONSTRAINT "director_project_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_project" ADD CONSTRAINT "director_project_client_id_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."client"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_project" ADD CONSTRAINT "director_project_deal_id_deal_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deal"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_receipt" ADD CONSTRAINT "director_receipt_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_receipt" ADD CONSTRAINT "director_receipt_turn_id_director_turn_id_fk" FOREIGN KEY ("turn_id") REFERENCES "public"."director_turn"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_receipt" ADD CONSTRAINT "director_receipt_source_id_director_turn_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."director_turn"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_receipt" ADD CONSTRAINT "director_receipt_project_id_director_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."director_project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_receipt" ADD CONSTRAINT "director_receipt_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_receipt" ADD CONSTRAINT "director_receipt_record_id_director_record_id_fk" FOREIGN KEY ("record_id") REFERENCES "public"."director_record"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_receipt" ADD CONSTRAINT "director_receipt_recipient_user_id_fk" FOREIGN KEY ("recipient") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_record" ADD CONSTRAINT "director_record_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_record" ADD CONSTRAINT "director_record_project_id_director_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."director_project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_record" ADD CONSTRAINT "director_record_document_id_document_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."document"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_record" ADD CONSTRAINT "director_record_source_id_director_turn_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."director_turn"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_record" ADD CONSTRAINT "director_record_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_settings" ADD CONSTRAINT "director_settings_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_turn" ADD CONSTRAINT "director_turn_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_turn" ADD CONSTRAINT "director_turn_chat_id_director_chat_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."director_chat"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "director_history" ON "director_chat" USING btree ("created_by","project_id","updated_at");--> statement-breakpoint
CREATE INDEX "director_owner" ON "director_project" USING btree ("created_by","archived");--> statement-breakpoint
CREATE UNIQUE INDEX "director_once" ON "director_receipt" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "director_task" ON "director_receipt" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX "director_result" ON "director_receipt" USING btree ("turn_id");--> statement-breakpoint
CREATE INDEX "director_records" ON "director_record" USING btree ("project_id","created_by","kind");--> statement-breakpoint
CREATE INDEX "director_documents" ON "director_record" USING btree ("document_id");--> statement-breakpoint
CREATE UNIQUE INDEX "director_user" ON "director_settings" USING btree ("created_by");--> statement-breakpoint
CREATE UNIQUE INDEX "director_operation" ON "director_turn" USING btree ("created_by","request_id");--> statement-breakpoint
CREATE INDEX "director_turns" ON "director_turn" USING btree ("chat_id","created_at");