import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

const ts = (name: string) => timestamp(name, { withTimezone: true });

export type AutomationTrigger =
  | { type: "deal.stage_changed"; stageId?: string | null; stageKind?: "open" | "won" | "lost" | null }
  | { type: "client.created" }
  | { type: "mail.received" }
  | { type: "mail.no_reply"; days: number }
  | { type: "deal.idle"; days: number }
  | { type: "task.overdue" }
  | { type: "invoice.overdue"; days: number };

export type AutomationAction =
  | { type: "create_task"; title: string; dueInDays: number; assignee: "owner" | string; priority?: "low" | "normal" | "high" }
  | { type: "notify"; text: string; to: "owner" | "admins" | string }
  | { type: "send_email"; templateId: string; accountId: string }
  | { type: "set_stage"; stageId: string }
  | { type: "assign_owner"; userId: string }
  | { type: "add_note"; text: string };

export const automationRule = pgTable("automation_rule", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  trigger: jsonb("trigger").$type<AutomationTrigger>().notNull(),
  actions: jsonb("actions").$type<AutomationAction[]>().notNull().default([]),
  runCount: integer("run_count").notNull().default(0),
  lastRunAt: ts("last_run_at"),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: ts("created_at").defaultNow().notNull(),
  updatedAt: ts("updated_at").defaultNow().notNull().$onUpdate(() => new Date()),
});

export const automationRun = pgTable(
  "automation_run",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ruleId: uuid("rule_id").notNull().references(() => automationRule.id, { onDelete: "cascade" }),
    /** What the rule fired for; unique per rule so time-based rules fire once per occurrence. */
    entityKey: text("entity_key").notNull(),
    ok: boolean("ok").notNull().default(true),
    message: text("message"),
    createdAt: ts("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("automation_run_uq").on(t.ruleId, t.entityKey), index("automation_run_created_idx").on(t.createdAt)],
);
