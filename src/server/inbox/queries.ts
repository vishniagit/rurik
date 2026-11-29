import "server-only";
import { and, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { client, document, inboxItem, user } from "@/db/schema";
import { currentHiddenFolders, documentFolderVisible } from "@/server/documents/folders";

export type InboxView = "new" | "done" | "dismissed";

/** Email-sourced items are visible only if their mailbox is visible to the user. */
export function visibleInboxWhere(accountIds: string[]): SQL {
  const ids = accountIds.length ? sql.join(accountIds.map((i) => sql`${i}::uuid`), sql`, `) : sql`null::uuid`;
  return sql`(${inboxItem.source} <> 'email' or exists (select 1 from mail_message m where m.id::text = ${inboxItem.sourceRef} and m.account_id in (${ids})))`;
}

export async function listInbox(view: InboxView, accountIds: string[]) {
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
    .where(and(where, visibleInboxWhere(accountIds)))
    .orderBy(desc(inboxItem.createdAt))
    .limit(300);
}

export async function getInboxItem(id: string, accountIds: string[]) {
  const [row] = await db
    .select({ item: inboxItem, clientName: client.name, userName: user.name })
    .from(inboxItem)
    .leftJoin(client, eq(client.id, inboxItem.clientId))
    .leftJoin(user, eq(user.id, inboxItem.userId))
    .where(and(eq(inboxItem.id, id), visibleInboxWhere(accountIds)));
  if (!row) return null;
  const docs = row.item.documentIds.length
    ? await db.select({ id: document.id, title: document.title, mime: document.mime, hasThumb: document.hasThumb, size: document.size }).from(document)
        .where(and(inArray(document.id, row.item.documentIds), documentFolderVisible(await currentHiddenFolders())))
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
