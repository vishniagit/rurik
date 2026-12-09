import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { client, task } from "@/db/schema";
import { moscowToUtc, nextOccurrence } from "@/lib/validation/crm";
import { parseTaskText } from "@/lib/ru-date";
import { bestMention } from "@/lib/ru-names";
import { logActivity } from "@/server/activity";

/** Mark a task done or reopen it (shared by the app and the Telegram bot). Recurring tasks spawn their next occurrence once. */
export async function setTaskDone(id: string, done: boolean, actorId: string) {
  // One transaction: a recurring task never ends up done without its next occurrence.
  return db.transaction(async (tx) => {
    // Done from open (own task) or from review (accepted); reopened from done or review (taken back).
    const [t] = await tx.update(task).set({ status: done ? "done" : "open", completedAt: done ? new Date() : null, ...(done ? {} : { submittedAt: null }) })
      .where(and(eq(task.id, id), inArray(task.status, done ? ["open", "review"] : ["done", "review"]))).returning();
    if (!t) return null;
    // A personal task leaves no trace in the client's feed: the team reads it. A delegated one shows its result.
    if (t.clientId && done && !t.isPrivate) {
      const summary = (t.result ? `${t.title} — ${t.result}` : t.title).slice(0, 280);
      await logActivity({ clientId: t.clientId, dealId: t.dealId, type: "task_done", summary, refType: "task", refId: t.id, actorId }, tx);
    }
    if (done && t.recurrence && t.dueAt) {
      // The finished one no longer repeats, so a second "done" never creates another copy.
      const [claimed] = await tx.update(task).set({ recurrence: null }).where(and(eq(task.id, t.id), sql`${task.recurrence} is not null`)).returning({ id: task.id });
      if (claimed) {
        let next = nextOccurrence(t.dueAt, t.recurrence);
        while (next.getTime() < Date.now() - 86_400_000) next = nextOccurrence(next, t.recurrence);
        await tx.insert(task).values({
          title: t.title, description: t.description, dueAt: next, dueHasTime: t.dueHasTime, priority: t.priority, recurrence: t.recurrence,
          assigneeId: t.assigneeId, clientId: t.clientId, dealId: t.dealId, createdBy: t.createdBy, isPrivate: t.isPrivate, reviewBy: t.reviewBy,
        });
      }
    }
    return t;
  });
}

/**
 * Move one occurrence to a new time. For a recurring task the series stays on its original schedule:
 * the next occurrence is created now, and the postponed one becomes a one-off.
 */
export async function postponeTask(id: string, dueAt: Date, dueHasTime: boolean, extra: Partial<typeof task.$inferInsert> = {}) {
  return db.transaction(async (tx) => {
    const [t] = await tx.select().from(task).where(and(eq(task.id, id), eq(task.status, "open"))).for("update");
    if (!t) return false;
    if (t.recurrence && t.dueAt) {
      let next = nextOccurrence(t.dueAt, t.recurrence);
      while (next.getTime() < Date.now() - 86_400_000) next = nextOccurrence(next, t.recurrence);
      await tx.insert(task).values({
        title: t.title, description: t.description, dueAt: next, dueHasTime: t.dueHasTime, priority: t.priority, recurrence: t.recurrence,
        assigneeId: t.assigneeId, clientId: t.clientId, dealId: t.dealId, createdBy: t.createdBy, isPrivate: t.isPrivate, reviewBy: t.reviewBy,
      });
    }
    await tx.update(task).set({ ...extra, dueAt, dueHasTime, remindedAt: null, recurrence: null }).where(eq(task.id, id));
    return true;
  });
}

/** Client named in a phrase («позвонить Ромашке…»); null when unsure. */
export async function clientMentioned(text: string, scopeOwner: string | null) {
  const rows = await db.select({ id: client.id, name: client.name }).from(client)
    .where(and(isNull(client.deletedAt), scopeOwner ? eq(client.ownerId, scopeOwner) : undefined)).orderBy(asc(client.name)).limit(3000);
  return bestMention(text, rows);
}

/** «/task позвонить Ромашке завтра в 15:00» → a task with date, time and client. */
export async function createTaskFromText(userId: string, text: string, opts: { clientId?: string | null; scopeOwner?: string | null } = {}) {
  const p = parseTaskText(text);
  const mentioned = opts.clientId ? null : await clientMentioned(p.title, opts.scopeOwner ?? null);
  const clientId = opts.clientId ?? mentioned?.id ?? null;
  const [t] = await db.insert(task).values({
    title: p.title.slice(0, 300), dueAt: p.date ? moscowToUtc(p.date, p.time ?? "23:59") : null, dueHasTime: !!(p.date && p.time),
    assigneeId: userId, createdBy: userId, clientId,
  }).returning();
  if (clientId) await logActivity({ clientId, type: "task_created", summary: t.title, refType: "task", refId: t.id, actorId: userId });
  const [c] = clientId ? await db.select({ name: client.name }).from(client).where(eq(client.id, clientId)) : [];
  return { task: t, parsed: p, clientName: c?.name ?? null };
}
