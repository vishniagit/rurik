import { sql } from "drizzle-orm";
import { bigint, date, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { client, deal } from "./crm";

const ts = (name: string) => timestamp(name, { withTimezone: true });

export type ContractTerms = {
  number: string | null; signedOn: string | null; endsOn: string | null; autoRenewal: boolean; noticeDays: number | null;
  amount: number | null; counterparty: string | null; counterpartyInn: string | null; subject: string | null;
  source: "ai" | "manual"; checkedAt: string;
};

/**
 * «custom» — made by people. «clients» — the root «Клиенты», «client» — a client's folder, «category» — its subfolders;
 * the last three are kept by the system.
 */
export type FolderKind = "custom" | "clients" | "client" | "category";
export type FolderAccess = "all" | "admins" | "users";

export const folder = pgTable(
  "folder",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    parentId: uuid("parent_id").references((): AnyPgColumn => folder.id, { onDelete: "cascade" }),
    kind: text("kind").$type<FolderKind>().notNull().default("custom"),
    clientId: uuid("client_id").references(() => client.id, { onDelete: "cascade" }),
    /** Who may see the folder and everything inside it. Admins always do. */
    access: text("access").$type<FolderAccess>().notNull().default("all"),
    accessUserIds: text("access_user_ids").array().notNull().default(sql`'{}'::text[]`),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: ts("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("folder_root_idx").on(t.kind).where(sql`kind = 'clients'`),
    uniqueIndex("folder_client_idx").on(t.clientId).where(sql`kind = 'client'`),
    uniqueIndex("folder_category_idx").on(t.parentId, t.name).where(sql`kind = 'category'`),
  ],
);

export const document = pgTable(
  "document",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    filing: jsonb("filing").$type<import("../../lib/crm/filing").Filing>(),
    folderId: uuid("folder_id").references(() => folder.id, { onDelete: "set null" }),
    clientId: uuid("client_id").references(() => client.id, { onDelete: "set null" }),
    dealId: uuid("deal_id").references(() => deal.id, { onDelete: "set null" }),
    consultationId: uuid("consultation_id"),
    /** Short digest of the content and the subfolder it belongs to. */
    summary: text("summary"),
    category: text("category"),
    /** A client the system thinks of but is not sure enough to link. */
    suggestedClientId: uuid("suggested_client_id").references(() => client.id, { onDelete: "set null" }),
    /** Why the client was linked or suggested, in words. */
    linkReason: text("link_reason"),
    linkedBy: text("linked_by").$type<"rule" | "ai">(),
    /** Set once the system has looked for a client, so it does not ask Claude twice. */
    analyzedAt: ts("analyzed_at"),
    mime: text("mime").notNull(),
    size: bigint("size", { mode: "number" }).notNull(),
    version: integer("version").notNull().default(1),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    textContent: text("text_content"),
    textStatus: text("text_status").$type<"pending" | "done" | "failed" | "none">().notNull().default("pending"),
    hasThumb: integer("has_thumb").notNull().default(0),
    hasPreview: integer("has_preview").notNull().default(0),
    pages: integer("pages"),
    source: text("source").$type<"upload" | "email" | "telegram">().notNull().default("upload"),
    sourceRef: text("source_ref"),
    /** Contract terms (found by Claude in the text or set by hand): drive the «истекает договор» reminders. */
    contract: jsonb("contract").$type<ContractTerms | null>(),
    contractEnd: date("contract_end"),
    contractRemindedAt: ts("contract_reminded_at"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: ts("created_at").defaultNow().notNull(),
    updatedAt: ts("updated_at").defaultNow().notNull().$onUpdate(() => new Date()),
    deletedAt: ts("deleted_at"),
  },
  (t) => [
    index("document_client_idx").on(t.clientId),
    index("document_consultation_idx").on(t.consultationId),
    index("document_contract_end_idx").on(t.contractEnd),
    index("document_folder_idx").on(t.folderId),
    index("document_fts_idx").using("gin", sql`to_tsvector('russian', coalesce(${t.title}, '') || ' ' || coalesce(${t.textContent}, ''))`),
    index("document_title_trgm").using("gin", sql`${t.title} gin_trgm_ops`),
  ],
);

export const documentVersion = pgTable(
  "document_version",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id").notNull().references(() => document.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    filename: text("filename").notNull(),
    mime: text("mime").notNull(),
    size: bigint("size", { mode: "number" }).notNull(),
    sha256: text("sha256").notNull(),
    storageKey: text("storage_key").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: ts("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("document_version_doc_idx").on(t.documentId, t.version)],
);
