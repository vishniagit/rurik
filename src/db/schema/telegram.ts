import { bigint, date, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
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
