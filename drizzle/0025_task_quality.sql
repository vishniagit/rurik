ALTER TABLE "task" ADD COLUMN "review_by" text;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "ack_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "result" text;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "submitted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "review_note" text;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "returned_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "postponements" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_review_by_user_id_fk" FOREIGN KEY ("review_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_review_idx" ON "task" USING btree ("review_by","status");--> statement-breakpoint
UPDATE "task" SET "ack_at" = "created_at";--> statement-breakpoint
UPDATE "task" SET "review_by" = "created_by" WHERE "status" = 'open' AND NOT "is_private" AND "created_by" IS NOT NULL AND "assignee_id" IS NOT NULL AND "created_by" <> "assignee_id";
