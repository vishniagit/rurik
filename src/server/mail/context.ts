import "server-only";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { client, deal, pipelineStage, task } from "@/db/schema";

/** Compact client context shown next to correspondence and inbox items. */
export async function clientContext(clientId: string) {
  const [c] = await db.select({ name: client.name, phone: client.phone, status: client.status }).from(client).where(eq(client.id, clientId));
  if (!c) return null;
  const [deals, tasks] = await Promise.all([
    db.select({ id: deal.id, title: deal.title, amount: deal.amount, stage: pipelineStage.name, color: pipelineStage.color }).from(deal)
      .innerJoin(pipelineStage, eq(pipelineStage.id, deal.stageId))
      .where(and(eq(deal.clientId, clientId), isNull(deal.deletedAt), eq(pipelineStage.kind, "open"))).limit(5),
    db.select({ id: task.id, title: task.title, dueAt: task.dueAt }).from(task)
      .where(and(eq(task.clientId, clientId), eq(task.status, "open"))).orderBy(sql`${task.dueAt} asc nulls last`, asc(task.createdAt)).limit(5),
  ]);
  return { id: clientId, ...c, deals, tasks: tasks.map((t) => ({ ...t, dueAt: t.dueAt?.toISOString() ?? null })) };
}
export type ClientContext = NonNullable<Awaited<ReturnType<typeof clientContext>>>;
