DROP INDEX "document_version_doc_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "document_version_doc_idx" ON "document_version" USING btree ("document_id","version");