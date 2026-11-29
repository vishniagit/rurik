import "server-only";
import { and, asc, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { knowledgeArticle, user } from "@/db/schema";

const fts = sql`to_tsvector('russian', ${knowledgeArticle.title} || ' ' || ${knowledgeArticle.body})`;
const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

const columns = {
  id: knowledgeArticle.id, title: knowledgeArticle.title, category: knowledgeArticle.category, body: knowledgeArticle.body,
  pinned: knowledgeArticle.pinned, updatedAt: knowledgeArticle.updatedAt, createdBy: knowledgeArticle.createdBy, authorName: user.name,
};

/** Articles for the list and for search: all words of the query, or a part of the title. */
export async function listArticles(f: { q?: string; category?: string } = {}, limit = 200) {
  const where: SQL[] = [];
  const q = f.q?.trim();
  if (q) where.push(or(ilike(knowledgeArticle.title, like(q)), sql`${fts} @@ websearch_to_tsquery('russian', ${q})`)!);
  if (f.category) where.push(eq(knowledgeArticle.category, f.category));
  return db.select(columns).from(knowledgeArticle).leftJoin(user, eq(user.id, knowledgeArticle.updatedBy))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(knowledgeArticle.pinned), asc(knowledgeArticle.category), asc(knowledgeArticle.title)).limit(limit);
}

/** The few articles closest to a free text (any word may match), for the reply draft. */
export async function relevantArticles(text: string, limit = 3) {
  const q = text.trim().slice(0, 600);
  if (!q) return [];
  const query = sql`replace(plainto_tsquery('russian', ${q})::text, '&', '|')::tsquery`;
  return db.select({ id: knowledgeArticle.id, title: knowledgeArticle.title, body: knowledgeArticle.body })
    .from(knowledgeArticle).where(sql`${fts} @@ ${query}`)
    .orderBy(desc(sql`ts_rank(setweight(to_tsvector('russian', ${knowledgeArticle.title}), 'A') || setweight(to_tsvector('russian', ${knowledgeArticle.body}), 'C'), ${query})`))
    .limit(limit);
}

export async function getArticle(id: string) {
  const [a] = await db.select(columns).from(knowledgeArticle).leftJoin(user, eq(user.id, knowledgeArticle.updatedBy)).where(eq(knowledgeArticle.id, id));
  return a ?? null;
}

export async function articleCategories() {
  const rows = await db.selectDistinct({ category: knowledgeArticle.category }).from(knowledgeArticle).orderBy(asc(knowledgeArticle.category));
  return rows.map((r) => r.category).filter(Boolean);
}
