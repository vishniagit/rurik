import "server-only";
import { and, asc, desc, eq, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { activity, calendarEvent, client, deal, inboxItem, mailThread, pipelineStage, task, user } from "@/db/schema";

const dayStart = sql`date_trunc('day', now() at time zone 'Europe/Moscow') at time zone 'Europe/Moscow'`;
const dayEnd = sql`(date_trunc('day', now() at time zone 'Europe/Moscow') + interval '1 day') at time zone 'Europe/Moscow'`;
const monthStart = sql`date_trunc('month', now() at time zone 'Europe/Moscow') at time zone 'Europe/Moscow'`;

/** Counters shown as badges in the navigation. */
export async function navCounts(userId: string, role: string = "manager") {
  const { visibleAccountIds } = await import("@/server/mail/access");
  const { visibleInboxWhere } = await import("@/server/inbox/queries");
  const ids = await visibleAccountIds({ id: userId, role });
  const [[inbox], [mail], [tasks]] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(inboxItem).where(and(inArray(inboxItem.status, ["new", "suggested", "error"]), visibleInboxWhere(ids))),
    ids.length ? db.select({ n: sql<number>`coalesce(sum(${mailThread.unreadCount}), 0)::int` }).from(mailThread).where(and(eq(mailThread.archived, false), inArray(mailThread.accountId, ids))) : Promise.resolve([{ n: 0 }]),
    // Due today, plus results waiting for my check.
    db.select({ n: sql<number>`count(*)::int` }).from(task).where(or(
      and(eq(task.status, "open"), eq(task.assigneeId, userId), lt(task.dueAt, dayEnd as unknown as Date)),
      and(eq(task.status, "review"), eq(task.reviewBy, userId)),
    )),
  ]);
  const { unreadChats } = await import("@/server/clientbot/queries");
  const { ownerScope } = await import("@/server/scope");
  const chats = await unreadChats(await ownerScope({ id: userId, role })).catch(() => 0);
  return { "/inbox": inbox?.n ?? 0, "/mail": mail?.n ?? 0, "/tasks": tasks?.n ?? 0, "/chats": chats } as Record<string, number>;
}

export async function dashboardData(userId: string, scopeOwner: string | null = null) {
  const { clientIdVisible } = await import("@/server/scope");
  const [myTasks, events, pipeline, won, recent, newClients, overdue] = await Promise.all([
    db.select({ t: task, clientName: client.name }).from(task).leftJoin(client, eq(client.id, task.clientId))
      .where(and(eq(task.status, "open"), eq(task.assigneeId, userId), lt(task.dueAt, dayEnd as unknown as Date))).orderBy(asc(task.dueAt)).limit(12),
    db.select({ e: calendarEvent, clientName: client.name }).from(calendarEvent).leftJoin(client, eq(client.id, calendarEvent.clientId))
      .where(and(sql`${userId} = any(${calendarEvent.attendeeIds})`, gte(calendarEvent.endAt, new Date()), lt(calendarEvent.startAt, sql`now() + interval '3 days'` as unknown as Date)))
      .orderBy(asc(calendarEvent.startAt)).limit(8),
    db.select({ id: pipelineStage.id, name: pipelineStage.name, color: pipelineStage.color, kind: pipelineStage.kind, position: pipelineStage.position,
      n: sql<number>`count(${deal.id})::int`, sum: sql<string>`coalesce(sum(${deal.amount}), 0)` })
      .from(pipelineStage).leftJoin(deal, and(eq(deal.stageId, pipelineStage.id), isNull(deal.deletedAt)))
      .groupBy(pipelineStage.id).orderBy(asc(pipelineStage.position)),
    db.select({ n: sql<number>`count(*)::int`, sum: sql<string>`coalesce(sum(${deal.amount}), 0)` }).from(deal)
      .innerJoin(pipelineStage, eq(pipelineStage.id, deal.stageId))
      .where(and(eq(pipelineStage.kind, "won"), isNull(deal.deletedAt), gte(deal.closedAt, monthStart as unknown as Date))),
    db.select({ a: activity, clientName: client.name, actorName: user.name }).from(activity)
      .leftJoin(client, eq(client.id, activity.clientId)).leftJoin(user, eq(user.id, activity.actorId))
      .where(clientIdVisible(activity.clientId, scopeOwner))
      .orderBy(desc(activity.createdAt)).limit(10),
    db.select({ n: sql<number>`count(*)::int` }).from(client).where(and(isNull(client.deletedAt), gte(client.createdAt, monthStart as unknown as Date))),
    db.select({ n: sql<number>`count(*)::int` }).from(task).where(and(eq(task.status, "open"), eq(task.assigneeId, userId), lt(task.dueAt, dayStart as unknown as Date))),
  ]);
  return { myTasks, events, pipeline, won: won[0], recent, newClients: newClients[0]?.n ?? 0, overdue: overdue[0]?.n ?? 0 };
}
