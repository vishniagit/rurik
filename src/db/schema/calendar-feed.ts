import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth";

/** Secret per-user token for the read-only iCalendar subscription feed. */
export const calendarFeedToken = pgTable("calendar_feed_token", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
