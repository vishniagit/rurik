import { and, eq, gt, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { calendarEvent, client, task, telegramAccount, user } from "@/db/schema";
import { notifyUsers } from "@/server/notify";

const fmt = (d: Date) => new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", hour: "2-digit", minute: "2-digit" }).format(d);
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);

/** Runs every minute from the worker: task/event reminders and the morning digest. */
export async function remindersTick() {
  const now = new Date();
  let sent = 0;

  // Tasks with a time: remind 10 minutes before.
  const dueTasks = await db
    .select({ id: task.id, title: task.title, dueAt: task.dueAt, assigneeId: task.assigneeId, clientId: task.clientId, clientName: client.name })
    .from(task).leftJoin(client, eq(client.id, task.clientId))
    .where(and(eq(task.status, "open"), eq(task.dueHasTime, true), isNull(task.remindedAt), lte(task.dueAt, new Date(now.getTime() + 10 * 60_000)), gt(task.dueAt, new Date(now.getTime() - 60 * 60_000))));
  for (const t of dueTasks) {
    await db.update(task).set({ remindedAt: now }).where(eq(task.id, t.id));
    sent += await notifyUsers([t.assigneeId], "taskReminders", `⏰ <b>${esc(t.title)}</b> — в ${fmt(t.dueAt!)}${t.clientName ? `\nКлиент: ${esc(t.clientName)}` : ""}`, t.clientId ? `/clients/${t.clientId}` : "/tasks",
      [{ text: "✅ Выполнено", data: `td:${t.id}` }, { text: "⏰ +1 час", data: `th:${t.id}` }, { text: "📅 Завтра", data: `tt:${t.id}` }]);
  }

  // Events: remind remindMinutes before start.
  const events = await db
    .select({ e: calendarEvent, clientName: client.name })
    .from(calendarEvent).leftJoin(client, eq(client.id, calendarEvent.clientId))
    .where(and(isNull(calendarEvent.remindedAt), eq(calendarEvent.allDay, false), sql`${calendarEvent.remindMinutes} is not null`,
      sql`${calendarEvent.startAt} - make_interval(mins => ${calendarEvent.remindMinutes}) <= now()`, gt(calendarEvent.startAt, new Date(now.getTime() - 30 * 60_000))));
  for (const { e, clientName } of events) {
    await db.update(calendarEvent).set({ remindedAt: now }).where(eq(calendarEvent.id, e.id));
    sent += await notifyUsers(e.attendeeIds, "eventReminders", `📅 <b>${esc(e.title)}</b> в ${fmt(e.startAt)}${e.location ? `, ${esc(e.location)}` : ""}${clientName ? `\nКлиент: ${esc(clientName)}` : ""}`, "/calendar");
  }

  // Morning digest at each user's hour (Moscow), once per day.
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Moscow", hour: "numeric", hour12: false }).format(now));
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(now);
  const accounts = await db.select().from(telegramAccount);
  const { todayText } = await import("@/server/telegram/bot");
  const { digestExtras } = await import("@/server/telegram/extra");
  for (const a of accounts) {
    if (!a.prefs.digest || a.prefs.digestHour !== hour || a.lastDigestOn === today) continue;
    await db.update(telegramAccount).set({ lastDigestOn: today }).where(eq(telegramAccount.userId, a.userId));
    const [u] = await db.select({ role: user.role }).from(user).where(eq(user.id, a.userId));
    const extras = await digestExtras(a.userId, u?.role ?? "manager").catch(() => "");
    sent += await notifyUsers([a.userId], "digest", `☀️ <b>Доброе утро! План на сегодня</b>\n${await todayText(a.userId)}${extras ? `\n\n${extras}` : ""}`, "/tasks");
  }
  return { sent };
}
