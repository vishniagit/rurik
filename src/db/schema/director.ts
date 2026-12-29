import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { client, deal, task } from "./crm";
import { document } from "./documents";
import type { Card, Source } from "../../lib/director/types";

const audit = () => ({
  id: uuid("id").defaultRandom().primaryKey(),
  createdBy: text("created_by")
    .notNull()
    .references(() => user.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});
export const directorProject = pgTable(
  "director_project",
  {
    ...audit(),
    name: text().notNull(),
    goal: text().notNull().default(""),
    aliases: text().array().notNull().default([]),
    members: jsonb().$type<Record<string, "read" | "edit">>().notNull().default({}),
    archived: boolean().notNull().default(false),
    clientId: uuid("client_id").references(() => client.id, { onDelete: "set null" }),
    dealId: uuid("deal_id").references(() => deal.id, { onDelete: "set null" }),
  },
  (t) => [index("director_owner").on(t.createdBy, t.archived)],
);
const project = () => uuid("project_id").references(() => directorProject.id);
export const directorSettings = pgTable(
  "director_settings",
  { ...audit(), automatic: boolean().default(false).notNull() },
  (t) => [uniqueIndex("director_user").on(t.createdBy)],
);
export const directorChat = pgTable(
  "director_chat",
  {
    ...audit(),
    projectId: project(),
    name: text().notNull(),
    revision: integer().notNull().default(0),
    input: text().notNull().default(""),
    items: jsonb().$type<Card[]>().notNull().default([]),
    counter: integer().notNull().default(0),
    topic: uuid().references(() => directorProject.id),
  },
  (t) => [index("director_history").on(t.createdBy, t.projectId, t.updatedAt)],
);
export const directorTurn = pgTable(
  "director_turn",
  {
    ...audit(),
    chatId: uuid("chat_id")
      .notNull()
      .references(() => directorChat.id),
    requestId: uuid("request_id").notNull(),
    op: text().notNull(),
    revision: integer().notNull(),
    query: text().notNull().default(""),
    answer: text().notNull().default(""),
    spoken: text().notNull().default(""),
    sources: jsonb().$type<Source[]>().notNull().default([]),
    snapshot: jsonb().$type<Card[]>().notNull().default([]),
    selected: uuid().array().notNull().default([]),
    finished: boolean().notNull().default(false),
  },
  (t) => [
    uniqueIndex("director_operation").on(t.createdBy, t.requestId),
    index("director_turns").on(t.chatId, t.createdAt),
  ],
);
export const directorRecord = pgTable(
  "director_record",
  {
    ...audit(),
    projectId: project(),
    kind: text().notNull(),
    title: text().notNull(),
    body: text().notNull().default(""),
    folder: text().notNull().default(""),
    link: text(),
    version: integer().notNull().default(1),
    documentId: uuid("document_id").references(() => document.id, { onDelete: "set null" }),
    storageKey: text("storage_key"),
    size: integer().notNull().default(0),
    status: text().notNull().default("confirmed"),
    previous: uuid(),
    sourceId: uuid("source_id").references(() => directorTurn.id),
    dependencies: jsonb().$type<Source[]>().notNull().default([]),
    taskId: uuid("task_id").references(() => task.id, { onDelete: "set null" }),
  },
  (t) => [index("director_records").on(t.projectId, t.createdBy, t.kind), index("director_documents").on(t.documentId)],
);
export const directorReceipt = pgTable(
  "director_receipt",
  {
    ...audit(),
    itemId: uuid("item_id").notNull(),
    turnId: uuid("turn_id")
      .notNull()
      .references(() => directorTurn.id),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => directorTurn.id),
    projectId: project(),
    taskId: uuid("task_id").references(() => task.id, { onDelete: "set null" }),
    recordId: uuid("record_id").references(() => directorRecord.id),
    recipient: text().references(() => user.id),
    notice: text().notNull().default("none"),
    automatic: boolean().notNull().default(false),
    action: text().notNull(),
  },
  (t) => [
    uniqueIndex("director_once").on(t.itemId),
    index("director_task").on(t.taskId),
    index("director_result").on(t.turnId),
  ],
);
/** Messages of the Telegram groups the owner allowed the bot to read. */
export const directorGroupMessage = pgTable(
  "director_group_message",
  {
    ...audit(),
    groupKey: text("group_key").notNull(),
    groupId: text("group_id").notNull(),
    messageId: integer("message_id").notNull(),
    author: text().notNull(),
    authorId: text("author_id"),
    kind: text().notNull(),
    text: text().notNull().default(""),
    replyTo: text("reply_to").notNull().default(""),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull(),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    fileId: text("file_id"),
    fileName: text("file_name"),
    fileSize: integer("file_size"),
    duration: integer(),
    recordId: uuid("record_id").references(() => directorRecord.id),
    projectId: project(),
    turnId: uuid("turn_id").references(() => directorTurn.id),
    sortedAt: timestamp("sorted_at", { withTimezone: true }),
    /** Review items made from this message. Their receipts lead to the saved tasks and records. */
    items: uuid().array().notNull().default([]),
  },
  (t) => [
    uniqueIndex("director_group_once").on(t.groupId, t.messageId),
    index("director_group_queue").on(t.groupKey, t.sortedAt, t.sentAt),
  ],
);
/** People seen in a group: its administrators, authors and those who joined or left. The Bot API has no full list. */
export const directorGroupMember = pgTable(
  "director_group_member",
  {
    ...audit(),
    groupKey: text("group_key").notNull(),
    telegramId: text("telegram_id").notNull(),
    name: text().notNull(),
    username: text(),
    bot: boolean().notNull().default(false),
    role: text().notNull().default("member"),
  },
  (t) => [uniqueIndex("director_group_person").on(t.groupKey, t.telegramId)],
);
