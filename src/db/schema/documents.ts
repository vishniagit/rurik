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

export const folder = pgTable("folder", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  parentId: uuid("parent_id").references((): AnyPgColumn => folder.id, { onDelete: "cascade" }),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: ts("created_at").defaultNow().notNull(),
});

export const document = pgTable(
  "document",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    folderId: uuid("folder_id").references(() => folder.id, { onDelete: "set null" }),
    clientId: uuid("client_id").references(() => client.id, { onDelete: "set null" }),
    dealId: uuid("deal_id").references(() => deal.id, { onDelete: "set null" }),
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
