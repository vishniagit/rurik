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
    /** Shared-mailbox workflow: who handles the conversation and whether it still needs work. */
    status: text("status").$type<"open" | "closed">().notNull().default("open"),
    assigneeId: text("assignee_id").references(() => user.id, { onDelete: "set null" }),
    /** mail_label ids */
    labels: text("labels").array().notNull().default(sql`'{}'::text[]`),
    snoozedUntil: ts("snoozed_until"),
    snoozedBy: text("snoozed_by").references(() => user.id, { onDelete: "set null" }),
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

export type OutboxPayload = { to: Addr[]; cc: Addr[]; subject: string; text: string; replyTo: string | null; documentIds: string[]; clientId: string | null; followupDays: number | null; /** Invoice/act sent with this letter: marked «отправлен» once SMTP accepts it. */ billingDocId?: string | null };

/** Scheduled («отправить позже») messages; the worker sends them at `sendAt`. */
export const mailOutbox = pgTable(
  "mail_outbox",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id").notNull().references(() => mailAccount.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    payload: jsonb("payload").$type<OutboxPayload>().notNull(),
    sendAt: ts("send_at").notNull(),
    status: text("status").$type<"scheduled" | "sending" | "sent" | "failed" | "cancelled">().notNull().default("scheduled"),
    error: text("error"),
    threadId: uuid("thread_id"),
    claimedAt: ts("claimed_at"),
    smtpDoneAt: ts("smtp_done_at"),
    createdAt: ts("created_at").defaultNow().notNull(),
  },
  (t) => [index("mail_outbox_user_idx").on(t.userId, t.status, t.sendAt)],
);

/** «Напомнить, если не ответят»: checked periodically against new incoming mail in the thread. */
export const mailFollowup = pgTable(
  "mail_followup",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    threadId: uuid("thread_id").notNull().references(() => mailThread.id, { onDelete: "cascade" }),
    sentAt: ts("sent_at").notNull(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    dueAt: ts("due_at").notNull(),
    status: text("status").$type<"waiting" | "replied" | "reminded" | "cancelled">().notNull().default("waiting"),
    createdAt: ts("created_at").defaultNow().notNull(),
  },
  (t) => [index("mail_followup_due_idx").on(t.status, t.dueAt), index("mail_followup_thread_idx").on(t.threadId)],
);

export const mailLabel = pgTable("mail_label", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  color: text("color").notNull().default("slate"),
  position: integer("position").notNull().default(0),
  createdAt: ts("created_at").defaultNow().notNull(),
});

export type MailRuleConditions = { from?: string; to?: string; subject?: string; body?: string; accountId?: string | null };
export type MailRuleActions = { labelId?: string | null; assigneeId?: string | null; close?: boolean; archive?: boolean; markRead?: boolean; skipInbox?: boolean; notify?: boolean };

/** «Если письмо такое → сделать так» for incoming mail, applied in order. */
export const mailRule = pgTable("mail_rule", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  conditions: jsonb("conditions").$type<MailRuleConditions>().notNull().default({}),
  actions: jsonb("actions").$type<MailRuleActions>().notNull().default({}),
  position: integer("position").notNull().default(0),
  matched: integer("matched").notNull().default(0),
  createdAt: ts("created_at").defaultNow().notNull(),
});

/** A person's own signature, used instead of the mailbox signature in letters they write. */
export const mailSignature = pgTable("mail_signature", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  text: text("text").notNull(),
  updatedAt: ts("updated_at").defaultNow().notNull().$onUpdate(() => new Date()),
});
