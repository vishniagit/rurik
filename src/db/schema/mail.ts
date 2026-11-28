import { sql } from "drizzle-orm";
import { bigint, boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { client } from "./crm";
import { mailAccount } from "./settings";

const ts = (name: string) => timestamp(name, { withTimezone: true });
export type Addr = { name?: string; address: string };
export type MailAttachment = { filename: string; size: number; mime: string; documentId?: string | null; contentId?: string | null };

export const mailThread = pgTable(
  "mail_thread",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id").notNull().references(() => mailAccount.id, { onDelete: "cascade" }),
    subject: text("subject").notNull().default(""),
    clientId: uuid("client_id").references(() => client.id, { onDelete: "set null" }),
    lastMessageAt: ts("last_message_at").notNull(),
    messageCount: integer("message_count").notNull().default(0),
    unreadCount: integer("unread_count").notNull().default(0),
    participants: text("participants").array().notNull().default(sql`'{}'::text[]`),
    lastSnippet: text("last_snippet"),
    lastFrom: text("last_from"),
    hasAttachments: boolean("has_attachments").notNull().default(false),
    archived: boolean("archived").notNull().default(false),
  },
  (t) => [index("mail_thread_account_idx").on(t.accountId, t.lastMessageAt), index("mail_thread_client_idx").on(t.clientId, t.lastMessageAt)],
);

export const mailMessage = pgTable(
  "mail_message",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id").notNull().references(() => mailAccount.id, { onDelete: "cascade" }),
    threadId: uuid("thread_id").notNull().references(() => mailThread.id, { onDelete: "cascade" }),
    folder: text("folder").notNull(),
    uidValidity: bigint("uid_validity", { mode: "number" }),
    uid: bigint("uid", { mode: "number" }),
    messageId: text("message_id"),
    inReplyTo: text("in_reply_to"),
    references: text("references").array().notNull().default(sql`'{}'::text[]`),
    direction: text("direction").$type<"in" | "out">().notNull(),
    fromAddr: text("from_addr"),
    fromName: text("from_name"),
    to: jsonb("to").$type<Addr[]>().notNull().default([]),
    cc: jsonb("cc").$type<Addr[]>().notNull().default([]),
    subject: text("subject").notNull().default(""),
    date: ts("date").notNull(),
    snippet: text("snippet"),
    textBody: text("text_body"),
    htmlBody: text("html_body"),
    attachments: jsonb("attachments").$type<MailAttachment[]>().notNull().default([]),
    isRead: boolean("is_read").notNull().default(false),
    isStarred: boolean("is_starred").notNull().default(false),
    clientId: uuid("client_id").references(() => client.id, { onDelete: "set null" }),
    sentBy: text("sent_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: ts("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("mail_message_uid_uq").on(t.accountId, t.folder, t.uidValidity, t.uid),
    index("mail_message_msgid_idx").on(t.accountId, t.messageId),
    index("mail_message_thread_idx").on(t.threadId, t.date),
    index("mail_message_fts_idx").using("gin", sql`to_tsvector('russian', coalesce(${t.subject}, '') || ' ' || coalesce(${t.textBody}, ''))`),
  ],
);

/** Per account+folder IMAP sync cursor. */
export const mailSyncState = pgTable(
  "mail_sync_state",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id").notNull().references(() => mailAccount.id, { onDelete: "cascade" }),
    folder: text("folder").notNull(),
    uidValidity: bigint("uid_validity", { mode: "number" }),
    lastUid: bigint("last_uid", { mode: "number" }).notNull().default(0),
    syncedAt: ts("synced_at"),
    error: text("error"),
  },
  (t) => [uniqueIndex("mail_sync_state_uq").on(t.accountId, t.folder)],
);
