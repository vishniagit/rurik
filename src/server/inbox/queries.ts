import "server-only";
import { and, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { client, document, inboxItem, user } from "@/db/schema";

export type InboxView = "new" | "done" | "dismissed";

export async function listInbox(view: InboxView) {
  const where: SQL =
    view === "new" ? inArray(inboxItem.status, ["new", "analyzing", "suggested", "error"]) : view === "done" ? eq(inboxItem.status, "done") : eq(inboxItem.status, "dismissed");
  return db
    .select({
      id: inboxItem.id, source: inboxItem.source, title: inboxItem.title, fromLabel: inboxItem.fromLabel, status: inboxItem.status,
      createdAt: inboxItem.createdAt, clientName: client.name, ai: inboxItem.ai, autoApplied: inboxItem.autoApplied, userName: user.name,
      snippet: sql<string>`left(regexp_replace(${inboxItem.body}, '\\s+', ' ', 'g'), 160)`,
      docs: sql<number>`coalesce(array_length(${inboxItem.documentIds}, 1), 0)`,
    })
    .from(inboxItem)
    .leftJoin(client, eq(client.id, inboxItem.clientId))
    .leftJoin(user, eq(user.id, inboxItem.userId))
    .where(where)
    .orderBy(desc(inboxItem.createdAt))
    .limit(300);
}

export async function getInboxItem(id: string) {
  const [row] = await db
    .select({ item: inboxItem, clientName: client.name, userName: user.name })
    .from(inboxItem)
    .leftJoin(client, eq(client.id, inboxItem.clientId))
    .leftJoin(user, eq(user.id, inboxItem.userId))
    .where(eq(inboxItem.id, id));
  if (!row) return null;
  const docs = row.item.documentIds.length
    ? await db.select({ id: document.id, title: document.title, mime: document.mime, hasThumb: document.hasThumb, size: document.size }).from(document).where(inArray(document.id, row.item.documentIds))
    : [];
  return { ...row.item, clientName: row.clientName, userName: row.userName, docs };
}

export async function inboxCounts() {
  const [r] = await db
    .select({ open: sql<number>`count(*) filter (where ${inboxItem.status} in ('new','analyzing','suggested','error'))::int` })
    .from(inboxItem);
  return r?.open ?? 0;
}

export async function aiUsageThisMonth() {
  const [r] = await db
    .select({ items: sql<number>`count(*)::int`, tokens: sql<number>`coalesce(sum(${inboxItem.aiTokens}), 0)::int` })
    .from(inboxItem)
    .where(and(sql`${inboxItem.aiTokens} is not null`, sql`${inboxItem.createdAt} >= date_trunc('month', now())`));
  return { items: r?.items ?? 0, tokens: Number(r?.tokens ?? 0) };
}
