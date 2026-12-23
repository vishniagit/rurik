import { sql } from "drizzle-orm";
import {
  boolean, date, index, integer, jsonb, numeric, pgTable, text, timestamp, uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";

const ts = (name: string) => timestamp(name, { withTimezone: true });
const audit = {
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: ts("created_at").defaultNow().notNull(),
  updatedAt: ts("updated_at").defaultNow().notNull().$onUpdate(() => new Date()),
};

export const client = pgTable(
  "client",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").$type<"company" | "person">().notNull().default("company"),
    name: text("name").notNull(),
    legalName: text("legal_name"),
    inn: text("inn"),
    kpp: text("kpp"),
    ogrn: text("ogrn"),
    phone: text("phone"),
    email: text("email"),
    website: text("website"),
    address: text("address"),
    director: text("director"),
    directorPost: text("director_post"),
    okved: text("okved"),
    /** State in the company registry (DaData): ACTIVE, LIQUIDATING, LIQUIDATED, BANKRUPT, REORGANIZING. */
    registryStatus: text("registry_status"),
    registryCheckedAt: ts("registry_checked_at"),
    description: text("description"),
    segment: text("segment").$type<"internal" | "external" | "unassigned">().notNull().default("unassigned"),
    status: text("status").$type<"cold" | "lead" | "active" | "paused" | "archived">().notNull().default("active"),
    source: text("source"),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    /** Extra mail domains that belong to this client (auto-linking of email). */
    emailDomains: text("email_domains").array().notNull().default(sql`'{}'::text[]`),
    ownerId: text("owner_id").references(() => user.id, { onDelete: "set null" }),
    lastActivityAt: ts("last_activity_at"),
    /** Values of admin-defined fields, keyed by custom_field.id. */
    custom: jsonb("custom").$type<Record<string, string>>().notNull().default({}),
    deletedAt: ts("deleted_at"),
    ...audit,
  },
  (t) => [
    index("client_name_trgm").using("gin", sql`${t.name} gin_trgm_ops`),
    index("client_inn_idx").on(t.inn),
    index("client_owner_idx").on(t.ownerId),
    index("client_status_idx").on(t.status),
  ],
);

export const contact = pgTable(
  "contact",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id").notNull().references(() => client.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: text("position"),
    phone: text("phone"),
    email: text("email"),
    telegram: text("telegram"),
    note: text("note"),
    isPrimary: boolean("is_primary").notNull().default(false),
    ...audit,
  },
  (t) => [index("contact_client_idx").on(t.clientId), index("contact_email_idx").on(sql`lower(${t.email})`)],
);

export const pipelineStage = pgTable("pipeline_stage", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  color: text("color").notNull().default("slate"),
  position: integer("position").notNull().default(0),
  kind: text("kind").$type<"open" | "won" | "lost">().notNull().default("open"),
  createdAt: ts("created_at").defaultNow().notNull(),
});

export const deal = pgTable(
  "deal",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id").notNull().references(() => client.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    amount: numeric("amount", { precision: 14, scale: 2 }),
    currency: text("currency").notNull().default("RUB"),
    stageId: uuid("stage_id").notNull().references(() => pipelineStage.id, { onDelete: "restrict" }),
    position: integer("position").notNull().default(0),
    ownerId: text("owner_id").references(() => user.id, { onDelete: "set null" }),
    expectedCloseDate: date("expected_close_date"),
    closedAt: ts("closed_at"),
    lossReason: text("loss_reason"),
    custom: jsonb("custom").$type<Record<string, string>>().notNull().default({}),
    description: text("description"),
    deletedAt: ts("deleted_at"),
    ...audit,
  },
  (t) => [index("deal_client_idx").on(t.clientId), index("deal_stage_idx").on(t.stageId, t.position)],
);

/** One move of a task's deadline to a later time (task.postponements). */
export type Postponement = { at: string; from: string | null; to: string | null; by: string; reason: string | null };

export const task = pgTable(
  "task",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    description: text("description"),
    dueAt: ts("due_at"),
    dueHasTime: boolean("due_has_time").notNull().default(false),
    priority: text("priority").$type<"low" | "normal" | "high">().notNull().default("normal"),
    /** «review»: a delegated task its assignee finished — waits for `reviewBy` to accept (done) or return it (open). */
    status: text("status").$type<"open" | "review" | "done">().notNull().default("open"),
    recurrence: text("recurrence").$type<"daily" | "weekdays" | "weekly" | "monthly">(),
    /** «Личная»: seen only by its assignee, who is always its author (see taskVisible in server/scope.ts). */
    isPrivate: boolean("is_private").notNull().default(false),
    assigneeId: text("assignee_id").references(() => user.id, { onDelete: "set null" }),
    clientId: uuid("client_id").references(() => client.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id").references(() => deal.id, { onDelete: "set null" }),
    completedAt: ts("completed_at"),
    remindedAt: ts("reminded_at"),
    /** Who delegated it and checks the result (null: one's own task). See src/server/task-flow.ts. */
    reviewBy: text("review_by").references(() => user.id, { onDelete: "set null" }),
    /** The assignee's «Принял в работу». */
    ackAt: ts("ack_at"),
    /** What was done — written by the assignee when finishing a delegated task. */
    result: text("result"),
    submittedAt: ts("submitted_at"),
    /** Why it was last sent back, and how many times. */
    reviewNote: text("review_note"),
    returnedCount: integer("returned_count").notNull().default(0),
    /** Each move of the deadline to a later time, with its reason. */
    postponements: jsonb("postponements").$type<Postponement[]>().notNull().default([]),
    ...audit,
  },
  (t) => [
    index("task_assignee_idx").on(t.assigneeId, t.status, t.dueAt),
    index("task_review_idx").on(t.reviewBy, t.status),
    index("task_client_idx").on(t.clientId),
  ],
);

export const note = pgTable(
  "note",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id").notNull().references(() => client.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id").references(() => deal.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    pinned: boolean("pinned").notNull().default(false),
    source: text("source").$type<"app" | "telegram" | "ai" | "email">().notNull().default("app"),
    ...audit,
  },
  (t) => [index("note_client_idx").on(t.clientId, t.createdAt)],
);

/** Unified timeline for a client card. Written by every module (notes, tasks, deals, mail, docs, telegram, calendar). */
export const activity = pgTable(
  "activity",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id").references(() => client.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id").references(() => deal.id, { onDelete: "set null" }),
    type: text("type").notNull(),
    summary: text("summary").notNull(),
    refType: text("ref_type"),
    refId: text("ref_id"),
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: ts("created_at").defaultNow().notNull(),
  },
  (t) => [index("activity_client_idx").on(t.clientId, t.createdAt), index("activity_created_idx").on(t.createdAt)],
);

/** Admin-managed dictionaries (client sources, tag suggestions…). */
export const dictionaryItem = pgTable("dictionary_item", {
  id: uuid("id").primaryKey().defaultRandom(),
  dictionary: text("dictionary").$type<"client_source" | "client_tag" | "deal_loss_reason">().notNull(),
  value: text("value").notNull(),
  position: integer("position").notNull().default(0),
  createdAt: ts("created_at").defaultNow().notNull(),
});

/** Audit log of sensitive actions (settings, users, deletions). */
export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    entity: text("entity"),
    entityId: text("entity_id"),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: ts("created_at").defaultNow().notNull(),
  },
  (t) => [index("audit_log_created_idx").on(t.createdAt)],
);
