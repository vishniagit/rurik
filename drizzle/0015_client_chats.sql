CREATE TABLE "client_chat" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tg_chat_id" bigint NOT NULL,
	"tg_username" text,
	"name" text NOT NULL,
	"phone" text,
	"client_id" uuid,
	"assignee_id" text,
	"status" text DEFAULT 'open' NOT NULL,
	"unread" integer DEFAULT 0 NOT NULL,
	"last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_text" text,
	"blocked" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_chat_tg_chat_id_unique" UNIQUE("tg_chat_id")
);
--> statement-breakpoint
CREATE TABLE "client_chat_message" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chat_id" uuid NOT NULL,
	"direction" text NOT NULL,
	"text" text DEFAULT '' NOT NULL,
	"document_id" uuid,
	"tg_message_id" bigint,
	"sent_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "client_chat" ADD CONSTRAINT "client_chat_client_id_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."client"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_chat" ADD CONSTRAINT "client_chat_assignee_id_user_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_chat_message" ADD CONSTRAINT "client_chat_message_chat_id_client_chat_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."client_chat"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_chat_message" ADD CONSTRAINT "client_chat_message_sent_by_user_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "client_chat_last_idx" ON "client_chat" USING btree ("last_message_at");--> statement-breakpoint
CREATE INDEX "client_chat_client_idx" ON "client_chat" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "client_chat_message_chat_idx" ON "client_chat_message" USING btree ("chat_id","created_at");