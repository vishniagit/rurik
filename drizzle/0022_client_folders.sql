ALTER TABLE "document" ADD COLUMN "consultation_id" uuid;--> statement-breakpoint
ALTER TABLE "document" ADD COLUMN "summary" text;--> statement-breakpoint
ALTER TABLE "document" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "document" ADD COLUMN "suggested_client_id" uuid;--> statement-breakpoint
ALTER TABLE "document" ADD COLUMN "link_reason" text;--> statement-breakpoint
ALTER TABLE "document" ADD COLUMN "linked_by" text;--> statement-breakpoint
ALTER TABLE "document" ADD COLUMN "analyzed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "folder" ADD COLUMN "kind" text DEFAULT 'custom' NOT NULL;--> statement-breakpoint
ALTER TABLE "folder" ADD COLUMN "client_id" uuid;--> statement-breakpoint
ALTER TABLE "folder" ADD COLUMN "access" text DEFAULT 'all' NOT NULL;--> statement-breakpoint
ALTER TABLE "folder" ADD COLUMN "access_user_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "document" ADD CONSTRAINT "document_suggested_client_id_client_id_fk" FOREIGN KEY ("suggested_client_id") REFERENCES "public"."client"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "folder" ADD CONSTRAINT "folder_client_id_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."client"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_consultation_idx" ON "document" USING btree ("consultation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "folder_root_idx" ON "folder" USING btree ("kind") WHERE kind = 'clients';--> statement-breakpoint
CREATE UNIQUE INDEX "folder_client_idx" ON "folder" USING btree ("client_id") WHERE kind = 'client';--> statement-breakpoint
CREATE UNIQUE INDEX "folder_category_idx" ON "folder" USING btree ("parent_id","name") WHERE kind = 'category';--> statement-breakpoint
UPDATE "document" SET "deleted_at" = now() WHERE "deleted_at" IS NOT NULL;
