import { bigint, boolean, date, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { client } from "./crm";
import { inboxItem } from "./inbox";

const ts = (name: string) => timestamp(name, { withTimezone: true });

export type TelegramPrefs = {
  newEmail: boolean; inbox: boolean; assigned: boolean; taskReminders: boolean; eventReminders: boolean; digest: boolean; digestHour: number;
  /** Payments and overdue invoices; absent in older rows = on. */
  money?: boolean;
  /** Messages from automation rules; absent = on. */
  automations?: boolean;
};
export const DEFAULT_TG_PREFS: TelegramPrefs = {
  newEmail: true, inbox: true, assigned: true, taskReminders: true, eventReminders: true, digest: true, digestHour: 9, money: true, automations: true,
};

export const telegramAccount = pgTable("telegram_account", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  chatId: bigint("chat_id", { mode: "number" }).notNull().unique(),
  username: text("username"),
  firstName: text("first_name"),
  prefs: jsonb("prefs").$type<TelegramPrefs>().notNull().default(DEFAULT_TG_PREFS),
  lastDigestOn: date("last_digest_on"),
  linkedAt: ts("linked_at").defaultNow().notNull(),
});

export const telegramLinkCode = pgTable("telegram_link_code", {
  code: text("code").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  expiresAt: ts("expires_at").notNull(),
});

/** Which bot message reported on an inbox item (so the bot can edit it after Принять/Отклонить). */
export const telegramItemMessage = pgTable("telegram_item_message", {
  itemId: uuid("item_id").primaryKey().references(() => inboxItem.id, { onDelete: "cascade" }),
  chatId: bigint("chat_id", { mode: "number" }).notNull(),
  messageId: integer("message_id").notNull(),
});

/** Conversations of customers with the company's client-facing bot. */
export const clientChat = pgTable(
  "client_chat",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tgChatId: bigint("tg_chat_id", { mode: "number" }).notNull().unique(),
    tgUsername: text("tg_username"),
    name: text("name").notNull(),
    phone: text("phone"),
    clientId: uuid("client_id").references(() => client.id, { onDelete: "set null" }),
    assigneeId: text("assignee_id").references(() => user.id, { onDelete: "set null" }),
    status: text("status").$type<"open" | "closed">().notNull().default("open"),
    unread: integer("unread").notNull().default(0),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).defaultNow().notNull(),
    lastText: text("last_text"),
    blocked: boolean("blocked").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("client_chat_last_idx").on(t.lastMessageAt), index("client_chat_client_idx").on(t.clientId)],
);

export const clientChatMessage = pgTable(
  "client_chat_message",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    chatId: uuid("chat_id").notNull().references(() => clientChat.id, { onDelete: "cascade" }),
    direction: text("direction").$type<"in" | "out">().notNull(),
    text: text("text").notNull().default(""),
    documentId: uuid("document_id"),
    tgMessageId: bigint("tg_message_id", { mode: "number" }),
    sentBy: text("sent_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("client_chat_message_chat_idx").on(t.chatId, t.createdAt)],
);
