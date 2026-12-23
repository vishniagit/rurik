ALTER TABLE "client" ADD COLUMN "segment" text DEFAULT 'unassigned' NOT NULL;
--> statement-breakpoint
ALTER TABLE "document" ADD COLUMN "filing" jsonb;
--> statement-breakpoint
ALTER TABLE "billing_doc" ADD COLUMN "filing" jsonb;
