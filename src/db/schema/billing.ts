import { sql } from "drizzle-orm";
import { boolean, date, index, integer, jsonb, numeric, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { client, deal } from "./crm";
import { document } from "./documents";

const ts = (name: string) => timestamp(name, { withTimezone: true });
const audit = {
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: ts("created_at").defaultNow().notNull(),
  updatedAt: ts("updated_at").defaultNow().notNull().$onUpdate(() => new Date()),
};

export type BillingRequisites = {
  at: string;
  company: Record<"name" | "legalName" | "inn" | "kpp" | "ogrn" | "address" | "bankName" | "bic" | "corrAccount" | "account" | "director" | "directorPost" | "accountant" | "phone" | "email" | "website", string>;
  client: Record<"name" | "legalName" | "inn" | "kpp" | "ogrn" | "address" | "director" | "directorPost" | "phone" | "email", string>;
  contactName: string;
};

/** VAT rate in percent; null = «Без НДС». Prices always include VAT. */
export type VatRate = 0 | 5 | 7 | 10 | 22 | null;

export const product = pgTable(
  "product",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    sku: text("sku"),
    kind: text("kind").$type<"goods" | "service">().notNull().default("service"),
    unit: text("unit").notNull().default("шт"),
    price: numeric("price", { precision: 14, scale: 2 }).notNull().default("0"),
    vatRate: integer("vat_rate").$type<VatRate>(),
    description: text("description"),
    isActive: boolean("is_active").notNull().default(true),
    deletedAt: ts("deleted_at"),
    ...audit,
  },
  (t) => [index("product_name_trgm").using("gin", sql`${t.name} gin_trgm_ops`)],
);

export const dealItem = pgTable(
  "deal_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dealId: uuid("deal_id").notNull().references(() => deal.id, { onDelete: "cascade" }),
    productId: uuid("product_id").references(() => product.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    unit: text("unit").notNull().default("шт"),
    qty: numeric("qty", { precision: 14, scale: 3 }).notNull().default("1"),
    price: numeric("price", { precision: 14, scale: 2 }).notNull().default("0"),
    discountPct: numeric("discount_pct", { precision: 5, scale: 2 }).notNull().default("0"),
    vatRate: integer("vat_rate").$type<VatRate>(),
    position: integer("position").notNull().default(0),
    createdAt: ts("created_at").defaultNow().notNull(),
  },
  (t) => [index("deal_item_deal_idx").on(t.dealId, t.position)],
);

export type BillingKind = "quote" | "invoice" | "act" | "contract";
export type BillingStatus = "draft" | "sent" | "partial" | "paid" | "signed" | "cancelled";
/** Snapshot of a line at the time the document was issued (later catalog edits don't change issued documents). */
export type BillingLine = { name: string; unit: string; qty: number; price: number; discountPct: number; vatRate: VatRate; amount: number; vat: number };

export const billingDoc = pgTable(
  "billing_doc",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").$type<BillingKind>().notNull(),
    number: text("number").notNull(),
    year: integer("year").notNull(),
    seq: integer("seq").notNull(),
    date: date("date").notNull(),
    dueDate: date("due_date"),
    clientId: uuid("client_id").notNull().references(() => client.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id").references(() => deal.id, { onDelete: "set null" }),
    basedOnId: uuid("based_on_id"),
    filing: jsonb("filing").$type<import("../../lib/crm/filing").Filing>(),
    status: text("status").$type<BillingStatus>().notNull().default("draft"),
    currency: text("currency").notNull().default("RUB"),
    lines: jsonb("lines").$type<BillingLine[]>().notNull().default([]),
    total: numeric("total", { precision: 14, scale: 2 }).notNull().default("0"),
    vatTotal: numeric("vat_total", { precision: 14, scale: 2 }).notNull().default("0"),
    paidTotal: numeric("paid_total", { precision: 14, scale: 2 }).notNull().default("0"),
    note: text("note"),
    /** Company and client requisites as of issue: every later PDF/DOCX of this document shows the same ones. */
    requisites: jsonb("requisites").$type<BillingRequisites>(),
    documentId: uuid("document_id").references(() => document.id, { onDelete: "set null" }),
    sentAt: ts("sent_at"),
    paidAt: ts("paid_at"),
    remindedAt: ts("reminded_at"),
    deletedAt: ts("deleted_at"),
    ...audit,
  },
  (t) => [
    uniqueIndex("billing_doc_seq_uq").on(t.kind, t.year, t.seq),
    index("billing_doc_client_idx").on(t.clientId, t.date),
    index("billing_doc_deal_idx").on(t.dealId),
    index("billing_doc_status_idx").on(t.kind, t.status, t.dueDate),
  ],
);

export const bankImport = pgTable("bank_import", {
  id: uuid("id").primaryKey().defaultRandom(),
  filename: text("filename").notNull(),
  account: text("account"),
  dateFrom: date("date_from"),
  dateTo: date("date_to"),
  total: integer("total").notNull().default(0),
  added: integer("added").notNull().default(0),
  matched: integer("matched").notNull().default(0),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: ts("created_at").defaultNow().notNull(),
});

export const payment = pgTable(
  "payment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id").references(() => billingDoc.id, { onDelete: "set null" }),
    clientId: uuid("client_id").references(() => client.id, { onDelete: "set null" }),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    date: date("date").notNull(),
    purpose: text("purpose"),
    payerName: text("payer_name"),
    payerInn: text("payer_inn"),
    docNumber: text("doc_number"),
    source: text("source").$type<"manual" | "bank">().notNull().default("manual"),
    importId: uuid("import_id").references(() => bankImport.id, { onDelete: "set null" }),
    /** Bank statement de-duplication key. */
    fingerprint: text("fingerprint"),
    ...audit,
  },
  (t) => [
    uniqueIndex("payment_fingerprint_uq").on(t.fingerprint),
    index("payment_invoice_idx").on(t.invoiceId),
    index("payment_client_idx").on(t.clientId, t.date),
  ],
);
