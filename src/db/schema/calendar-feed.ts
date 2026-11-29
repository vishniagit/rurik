import { boolean, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

/** Secret per-user token for the read-only iCalendar subscription feed. */
export const calendarFeedToken = pgTable("calendar_feed_token", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Two-way CalDAV sync of a user's Рюрик events with their external calendar (Яндекс, Nextcloud, …). */
export const calendarSync = pgTable("calendar_sync", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  serverUrl: text("server_url").notNull(),
  username: text("username").notNull(),
  passwordEnc: text("password_enc").notNull(),
  calendarUrl: text("calendar_url"),
  calendarName: text("calendar_name"),
  enabled: boolean("enabled").notNull().default(true),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  lastError: text("last_error"),
  lastStats: text("last_stats"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Which local event is which remote calendar object (per user). */
export const calendarSyncItem = pgTable(
  "calendar_sync_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    eventId: uuid("event_id"),
    remoteUid: text("remote_uid").notNull(),
    remoteUrl: text("remote_url"),
    etag: text("etag"),
    localHash: text("local_hash"),
    origin: text("origin").$type<"local" | "remote">().notNull(),
    detached: boolean("detached").notNull().default(false),
  },
  (t) => [uniqueIndex("calendar_sync_item_uid_uq").on(t.userId, t.remoteUid), index("calendar_sync_item_event_idx").on(t.eventId)],
);
