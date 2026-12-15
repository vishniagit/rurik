import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { GroupMessageInfo } from "@/lib/telegram/group-intake";
import { user } from "./auth";
import { client, deal } from "./crm";

const ts = (name: string) => timestamp(name, { withTimezone: true });

export const inboxItem = pgTable(
  "inbox_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    source: text("source").$type<"email" | "telegram" | "manual" | "document">().notNull(),
    sourceRef: text("source_ref"),
    groupMessage: jsonb("group_message").$type<GroupMessageInfo>(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    fromLabel: text("from_label"),
    documentIds: uuid("document_ids").array().notNull().default(sql`'{}'::uuid[]`),
    status: text("status").$type<"new" | "analyzing" | "suggested" | "done" | "dismissed" | "error">().notNull().default("new"),
    clientId: uuid("client_id").references(() => client.id, { onDelete: "set null" }),
    ai: jsonb("ai").$type<Record<string, unknown> | null>(),
    aiError: text("ai_error"),
    aiModel: text("ai_model"),
    aiTokens: integer("ai_tokens"),
    autoApplied: boolean("auto_applied").notNull().default(false),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    processedBy: text("processed_by").references(() => user.id, { onDelete: "set null" }),
    processedAt: ts("processed_at"),
    createdAt: ts("created_at").defaultNow().notNull(),
  },
  (t) => [index("inbox_item_status_idx").on(t.status, t.createdAt), index("inbox_item_source_idx").on(t.source, t.sourceRef)],
);

/** User corrections of AI suggestions — the last few are fed back to the model as examples. */
export const aiFeedback = pgTable("ai_feedback", {
  id: uuid("id").primaryKey().defaultRandom(),
  itemId: uuid("item_id").references(() => inboxItem.id, { onDelete: "set null" }),
  summary: text("summary").notNull(),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: ts("created_at").defaultNow().notNull(),
});

export const calendarEvent = pgTable(
  "calendar_event",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    description: text("description"),
    location: text("location"),
    startAt: ts("start_at").notNull(),
    endAt: ts("end_at").notNull(),
    allDay: boolean("all_day").notNull().default(false),
    color: text("color"),
    clientId: uuid("client_id").references(() => client.id, { onDelete: "set null" }),
    dealId: uuid("deal_id").references(() => deal.id, { onDelete: "set null" }),
    attendeeIds: text("attendee_ids").array().notNull().default(sql`'{}'::text[]`),
    remindMinutes: integer("remind_minutes").default(30),
    remindedAt: ts("reminded_at"),
    source: text("source").$type<"app" | "ai" | "ics" | "telegram" | "caldav">().notNull().default("app"),
    externalUid: text("external_uid"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: ts("created_at").defaultNow().notNull(),
    updatedAt: ts("updated_at").defaultNow().notNull().$onUpdate(() => new Date()),
  },
  (t) => [index("calendar_event_start_idx").on(t.startAt), index("calendar_event_client_idx").on(t.clientId)],
);
