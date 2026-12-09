import "server-only";
import { and, asc, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { activity, billingDoc, calendarEvent, consultation, deal, payment, pipelineStage, task } from "@/db/schema";
import { formatDateTime, formatDue } from "@/lib/format";
import { taskVisible } from "@/server/task-visible";

/** What counts as «переговоры» with a client: notes, letters, meetings and messages. */
const TALK = ["note_added", "email_in", "email_out", "consultation", "telegram", "telegram_out", "event"];

/**
 * «Сейчас по клиенту» data: last contact, next step, last consultation results, open deals, money. The caller has
 * already checked that the viewer may open this client (getClient with the owner scope). Shared by the client card
 * and the leader app.
 */
export async function clientSnapshot(clientId: string, viewerId: string | null = null) {
  const now = new Date();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(now);
  const [[lastTalk], [nextConsult], [nextTask], [nextEvent], [lastConsult], openDeals, [money], [lastPay]] = await Promise.all([
    db.select({ type: activity.type, summary: activity.summary, at: activity.createdAt }).from(activity)
      // A consultation counts once it was held — not when it was booked, moved or cancelled.
      .where(and(eq(activity.clientId, clientId), inArray(activity.type, TALK), sql`not (${activity.type} = 'consultation' and ${activity.summary} not like 'Проведена%')`))
      .orderBy(desc(activity.createdAt)).limit(1),
    db.select({ id: consultation.id, topic: consultation.topic, at: consultation.startAt }).from(consultation)
      .where(and(eq(consultation.clientId, clientId), eq(consultation.status, "planned"), gte(consultation.startAt, now))).orderBy(asc(consultation.startAt)).limit(1),
    db.select({ id: task.id, title: task.title, dueAt: task.dueAt, dueHasTime: task.dueHasTime }).from(task)
      .where(and(eq(task.clientId, clientId), eq(task.status, "open"), taskVisible(viewerId))).orderBy(sql`${task.dueAt} asc nulls last`).limit(1),
    db.select({ title: calendarEvent.title, at: calendarEvent.startAt }).from(calendarEvent)
      .where(and(eq(calendarEvent.clientId, clientId), gte(calendarEvent.startAt, now))).orderBy(asc(calendarEvent.startAt)).limit(1),
    db.select({ id: consultation.id, topic: consultation.topic, at: consultation.startAt, summary: consultation.summary, nextSteps: consultation.nextSteps }).from(consultation)
      .where(and(eq(consultation.clientId, clientId), eq(consultation.status, "done"))).orderBy(desc(consultation.startAt)).limit(1),
    db.select({ id: deal.id, title: deal.title, amount: deal.amount, stage: pipelineStage.name }).from(deal)
      .innerJoin(pipelineStage, eq(pipelineStage.id, deal.stageId))
      .where(and(eq(deal.clientId, clientId), isNull(deal.deletedAt), eq(pipelineStage.kind, "open"))).orderBy(desc(deal.updatedAt)).limit(3),
    db.select({
      unpaid: sql<string>`coalesce(sum(${billingDoc.total} - ${billingDoc.paidTotal}), 0)`,
      overdue: sql<number>`count(*) filter (where ${billingDoc.dueDate} < ${today})::int`,
    }).from(billingDoc).where(and(eq(billingDoc.clientId, clientId), eq(billingDoc.kind, "invoice"), inArray(billingDoc.status, ["sent", "partial"]), isNull(billingDoc.deletedAt))),
    db.select({ amount: payment.amount, date: payment.date }).from(payment).where(eq(payment.clientId, clientId)).orderBy(desc(payment.date)).limit(1),
  ]);

  // The nearest of: planned consultation, calendar event, open task with a date.
  const candidates = [
    nextConsult ? { at: nextConsult.at, text: `Консультация «${nextConsult.topic}»`, href: `/consultations/${nextConsult.id}`, when: formatDateTime(nextConsult.at) } : null,
    nextEvent ? { at: nextEvent.at, text: nextEvent.title, href: "/calendar?view=agenda", when: formatDateTime(nextEvent.at) } : null,
    nextTask?.dueAt ? { at: nextTask.dueAt, text: `Задача: ${nextTask.title}`, href: "/tasks?view=board", when: formatDue(nextTask.dueAt, nextTask.dueHasTime).label } : null,
  ].filter((x): x is NonNullable<typeof x> => !!x).sort((a, b) => +a.at - +b.at);
  const next = candidates[0] ?? (nextTask ? { text: `Задача: ${nextTask.title}`, href: "/tasks?view=nodate", when: "без срока" } : null);
  const overdueTask = nextTask?.dueAt && nextTask.dueAt < now && !nextTask.dueHasTime ? formatDue(nextTask.dueAt, false) : null;
  const unpaid = Number(money?.unpaid ?? 0);
  const dealsSum = openDeals.reduce((a, d) => a + Number(d.amount ?? 0), 0);

  return { lastTalk: lastTalk ?? null, next, overdueTask, lastConsult: lastConsult ?? null, openDeals, dealsSum, unpaid, overdueInvoices: money?.overdue ?? 0, lastPay: lastPay ?? null, nextIsTask: !!candidates[0]?.text.startsWith("Задача") };
}
