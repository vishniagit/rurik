import "server-only";
import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { client, mailAccount, mailMessage, mailThread, user } from "@/db/schema";

export type ThreadFilters = { account?: string; box?: "inbox" | "sent" | "all" | "unread" | "open" | "mine" | "snoozed"; label?: string; q?: string; clientId?: string; accountIds: string[]; meId?: string };

/** «Только свои клиенты»: correspondence with another manager's client is not shown (threads without a client are). */
async function threadScope(): Promise<SQL | undefined> {
  const { currentScope, clientIdVisible } = await import("@/server/scope");
  const scope = await currentScope();
  return scope ? clientIdVisible(mailThread.clientId, scope.owner) : undefined;
}

export async function listThreads(f: ThreadFilters, limit = 200) {
  if (!f.accountIds.length) return [];
  const where: SQL[] = [eq(mailThread.archived, false), inArray(mailThread.accountId, f.accountIds)];
  const scoped = await threadScope();
  if (scoped) where.push(scoped);
  if (f.account) where.push(eq(mailThread.accountId, f.account));
  if (f.clientId) where.push(eq(mailThread.clientId, f.clientId));
  if (f.box === "unread") where.push(sql`${mailThread.unreadCount} > 0`);
  if (f.box === "open") where.push(eq(mailThread.status, "open"), sql`exists (select 1 from ${mailMessage} m where m.thread_id = ${mailThread.id} and m.direction = 'in')`);
  if (f.box === "mine") where.push(f.meId ? eq(mailThread.assigneeId, f.meId) : sql`false`);
  if (f.label) where.push(sql`${f.label} = any(${mailThread.labels})`);
  // Snoozed conversations wait in their own box (search and the client card still find them).
  if (f.box === "snoozed") where.push(sql`${mailThread.snoozedUntil} > now()`);
  else if (!f.q?.trim() && !f.clientId && f.box !== "all" && f.box !== "sent") where.push(sql`(${mailThread.snoozedUntil} is null or ${mailThread.snoozedUntil} <= now())`);
  if (f.box === "inbox" || f.box === undefined) where.push(sql`exists (select 1 from ${mailMessage} m where m.thread_id = ${mailThread.id} and m.direction = 'in')`);
  if (f.box === "sent") where.push(sql`exists (select 1 from ${mailMessage} m where m.thread_id = ${mailThread.id} and m.direction = 'out')`);
  if (f.q?.trim()) {
    const q = f.q.trim();
    where.push(or(
      ilike(mailThread.subject, `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`),
      sql`exists (select 1 from ${mailMessage} m where m.thread_id = ${mailThread.id} and (to_tsvector('russian', coalesce(m.subject,'') || ' ' || coalesce(m.text_body,'')) @@ websearch_to_tsquery('russian', ${q}) or m.from_addr ilike ${"%" + q + "%"}))`,
    )!);
  }
  return db
    .select({
      id: mailThread.id, subject: mailThread.subject, lastMessageAt: mailThread.lastMessageAt, messageCount: mailThread.messageCount,
      unreadCount: mailThread.unreadCount, lastSnippet: mailThread.lastSnippet, lastFrom: mailThread.lastFrom, hasAttachments: mailThread.hasAttachments,
      clientId: mailThread.clientId, clientName: client.name, accountEmail: mailAccount.email, status: mailThread.status,
      assigneeName: sql<string | null>`(select u.name from "user" u where u.id = ${mailThread.assigneeId})`,
      labels: mailThread.labels, snoozedUntil: mailThread.snoozedUntil,
    })
    .from(mailThread)
    .innerJoin(mailAccount, eq(mailAccount.id, mailThread.accountId))
    .leftJoin(client, eq(client.id, mailThread.clientId))
    .where(and(...where))
    .orderBy(desc(mailThread.lastMessageAt))
    .limit(limit);
}

export async function getThread(id: string, accountIds: string[]) {
  if (!accountIds.length) return null;
  const [t] = await db
    .select({ thread: mailThread, clientName: client.name, accountEmail: mailAccount.email })
    .from(mailThread)
    .innerJoin(mailAccount, eq(mailAccount.id, mailThread.accountId))
    .leftJoin(client, eq(client.id, mailThread.clientId))
    .where(and(eq(mailThread.id, id), inArray(mailThread.accountId, accountIds), await threadScope()));
  if (!t) return null;
  const messages = await db
    .select({ m: mailMessage, senderName: user.name })
    .from(mailMessage)
    .leftJoin(user, eq(user.id, mailMessage.sentBy))
    .where(eq(mailMessage.threadId, id))
    .orderBy(asc(mailMessage.date));
  return { ...t.thread, clientName: t.clientName, accountEmail: t.accountEmail, messages };
}

export async function mailAccountsForUser(userId: string) {
  return db
    .select({ id: mailAccount.id, email: mailAccount.email, displayName: mailAccount.displayName, ownerUserId: mailAccount.ownerUserId })
    .from(mailAccount)
    .where(and(eq(mailAccount.isActive, true), or(sql`${mailAccount.ownerUserId} is null`, eq(mailAccount.ownerUserId, userId))))
    .orderBy(asc(mailAccount.email));
}

export async function unreadCount(accountIds: string[]) {
  if (!accountIds.length) return 0;
  const [r] = await db.select({ n: sql<number>`coalesce(sum(${mailThread.unreadCount}), 0)::int` }).from(mailThread).where(and(eq(mailThread.archived, false), inArray(mailThread.accountId, accountIds)));
  return r?.n ?? 0;
}
