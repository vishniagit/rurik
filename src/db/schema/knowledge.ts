import { sql } from "drizzle-orm";
import { boolean, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

const ts = (name: string) => timestamp(name, { withTimezone: true });

/** Internal knowledge base: answers, instructions and wording the consultants reuse. */
export const knowledgeArticle = pgTable(
  "knowledge_article",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    category: text("category").notNull().default(""),
    body: text("body").notNull(),
    pinned: boolean("pinned").notNull().default(false),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: ts("created_at").defaultNow().notNull(),
    updatedAt: ts("updated_at").defaultNow().notNull().$onUpdate(() => new Date()),
  },
  (t) => [index("knowledge_article_fts_idx").using("gin", sql`to_tsvector('russian', ${t.title} || ' ' || ${t.body})`)],
);
