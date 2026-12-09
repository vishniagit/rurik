import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { task, user, type Postponement } from "@/db/schema";
import { escHtml } from "@/lib/html";
import { isDelegated } from "@/lib/task-flow";
import { audit } from "@/server/activity";
import type { TgButton } from "@/server/notify";

/**
 * Delegated tasks («поручения»): «Принял в работу», the assignee's result going to review, accept or return,
 * postponements with a reason. Shared by the web app, the leader app and the Telegram bot.
 */
type Actor = { id: string; name: string; role?: string | null };
type Task = typeof task.$inferSelect;
export type FlowResult = { ok: boolean; error?: string; message?: string; needReason?: boolean };

const fmtDue = (d: Date, withTime: boolean) =>
  new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "long", ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}) }).format(d);
const nameOf = async (id: string | null) => (id ? (await db.select({ name: user.name }).from(user).where(eq(user.id, id)))[0]?.name ?? "" : "");

async function tell(ids: (string | null)[], text: string, buttons?: TgButton[]) {
  const { notifyUsers } = await import("@/server/notify");
  await notifyUsers(ids, "assigned", text, "/tasks?view=review", buttons).catch(() => undefined);
}

export { isDelegated };
/** Finishing this task by `actorId` needs a result and goes for review. */
export const needsResult = (t: Task, actorId: string) => isDelegated(t) && t.assigneeId === actorId && t.status === "open";
export const canReviewTask = (t: Task, actor: Actor) => isDelegated(t) && t.status === "review" && (t.reviewBy === actor.id || actor.role === "admin");

/** The text of a delegation notice, with its due date. */
export function delegationText(setter: string, title: string, dueAt: Date | null, dueHasTime: boolean) {
  return `📝 ${escHtml(setter)} поручил(а) вам задачу: <b>${escHtml(title)}</b>${dueAt ? `\nСрок: ${fmtDue(dueAt, dueHasTime)}` : ""}\nНажмите «Принял», чтобы было видно, что задача у вас.`;
}
export const delegationButtons = (id: string): TgButton[] => [{ text: "👍 Принял", data: `ta:${id}` }, { text: "✅ Выполнено", data: `td:${id}` }];

/** «Принял в работу». */
export async function ackTask(id: string, actor: Actor): Promise<FlowResult> {
  const [t] = await db.select().from(task).where(eq(task.id, id));
  if (!t || t.assigneeId !== actor.id) return { ok: false, error: "Это не ваша задача" };
  if (t.ackAt) return { ok: true, message: "Уже отмечено" };
  await db.update(task).set({ ackAt: new Date() }).where(eq(task.id, id));
  return { ok: true, message: "Отмечено: задача у вас в работе" };
}

/** The assignee finishes a delegated task: the result goes to whoever set it. */
export async function submitTask(id: string, actor: Actor, text: string): Promise<FlowResult> {
  const result = text.trim().replace(/\s+\n/g, "\n");
  if (result.length < 3) return { ok: false, error: "Напишите, что сделано" };
  if (result.length > 2000) return { ok: false, error: "Итог слишком длинный — до 2000 знаков" };
  const [cur] = await db.select().from(task).where(eq(task.id, id));
  if (!cur || cur.status !== "open" || cur.assigneeId !== actor.id) return { ok: false, error: "Задача уже закрыта или не ваша" };
  if (!isDelegated(cur)) {
    // Not delegated (changed meanwhile): simply done, with the result kept.
    await db.update(task).set({ result }).where(eq(task.id, id));
    const { setTaskDone } = await import("@/server/tasks");
    await setTaskDone(id, true, actor.id);
    return { ok: true, message: "Задача выполнена" };
  }
  const [t] = await db.update(task).set({ status: "review", result, submittedAt: new Date(), ackAt: sql`coalesce(${task.ackAt}, now())`, remindedAt: null })
    .where(and(eq(task.id, id), eq(task.status, "open"), eq(task.assigneeId, actor.id))).returning();
  if (!t) return { ok: false, error: "Задача уже закрыта или не ваша" };
  await tell([t.reviewBy], `✅ ${escHtml(actor.name)} выполнил(а) поручение: <b>${escHtml(t.title)}</b>\nИтог: ${escHtml(result.slice(0, 600))}\n\nПримите или верните на доработку.`, [{ text: "👍 Принять", data: `tk:${id}` }]);
  const reviewer = await nameOf(t.reviewBy);
  return { ok: true, message: `Отправлено на проверку${reviewer ? `: ${reviewer}` : ""}` };
}

/** Whoever set it (or an admin) accepts the result: the task is done; the result goes to the client's feed. */
export async function acceptTask(id: string, actor: Actor): Promise<FlowResult> {
  const [t] = await db.select().from(task).where(eq(task.id, id));
  if (!t || !canReviewTask(t, actor)) return { ok: false, error: t?.status === "done" ? "Уже принято" : "Проверить может тот, кто поручил" };
  const { setTaskDone } = await import("@/server/tasks");
  const done = await setTaskDone(id, true, actor.id);
  if (!done) return { ok: false, error: "Задача уже закрыта" };
  await db.update(task).set({ reviewNote: null }).where(eq(task.id, id));
  if (t.assigneeId !== actor.id) await tell([t.assigneeId], `👍 ${escHtml(actor.name)} принял(а) работу: <b>${escHtml(t.title)}</b>`);
  return { ok: true, message: "Принято" };
}

/** …or sends it back with what to fix: the task is open again for its assignee. */
export async function returnTask(id: string, actor: Actor, text: string): Promise<FlowResult> {
  const note = text.trim();
  if (note.length < 3) return { ok: false, error: "Напишите, что доделать" };
  const [t] = await db.select().from(task).where(eq(task.id, id));
  if (!t || !canReviewTask(t, actor)) return { ok: false, error: "Вернуть может тот, кто поручил" };
  const [r] = await db.update(task).set({ status: "open", reviewNote: note.slice(0, 1000), returnedCount: sql`${task.returnedCount} + 1`, submittedAt: null, completedAt: null })
    .where(and(eq(task.id, id), eq(task.status, "review"))).returning({ id: task.id });
  if (!r) return { ok: false, error: "Задача уже не на проверке" };
  await audit(actor.id, "task.return", "task", id, { note: note.slice(0, 200) });
  await tell([t.assigneeId], `↩️ ${escHtml(actor.name)} вернул(а) на доработку: <b>${escHtml(t.title)}</b>\nЧто доделать: ${escHtml(note.slice(0, 600))}`, [{ text: "✅ Выполнено", data: `td:${id}` }]);
  return { ok: true, message: "Возвращено на доработку" };
}

/**
 * A new deadline for a task. A later one is a postponement: logged with its reason; from the assignee of a delegated
 * task the reason is required and whoever set it is told. Moving back right away («Вернуть») undoes the last entry.
 * Returns the fields to write together with the new due date, or `needReason`.
 */
export function planDueChange(t: Task, to: Date | null, actor: Actor, reason?: string | null):
  { ok: true; patch: Partial<Task>; postponed: Postponement | null } | { ok: false; needReason?: boolean; error: string } {
  const from = t.dueAt;
  const delegated = isDelegated(t);
  if (!to && delegated) return { ok: false, error: "У поручения должен быть срок" };
  const log = [...(t.postponements ?? [])];
  const later = !!from && !!to && to.getTime() - from.getTime() >= 60_000;
  if (!later) {
    const last = log.at(-1);
    // «Вернуть» right after a postponement: as if it never happened.
    if (last && to && last.by === actor.id && last.from === to.toISOString() && Date.now() - Date.parse(last.at) < 10 * 60_000) log.pop();
    return { ok: true, patch: log.length !== (t.postponements ?? []).length ? { postponements: log } : {}, postponed: null };
  }
  const byAssignee = delegated && actor.id === t.assigneeId;
  const why = (reason ?? "").trim().slice(0, 300);
  if (byAssignee && why.length < 3) return { ok: false, needReason: true, error: "Напишите, почему переносите срок" };
  const entry: Postponement = { at: new Date().toISOString(), from: from!.toISOString(), to: to!.toISOString(), by: actor.id, reason: why || null };
  const patch: Partial<Task> = { postponements: [...log, entry].slice(-30) };
  if (byAssignee && !t.ackAt) patch.ackAt = new Date();
  return { ok: true, patch, postponed: entry };
}

/** After a postponement by the assignee: whoever set the task hears about it, with the reason. */
export async function announcePostpone(t: Task, entry: Postponement | null, actor: Actor, dueHasTime: boolean) {
  if (!entry || !isDelegated(t) || actor.id !== t.assigneeId || !entry.to) return;
  const n = (t.postponements?.length ?? 0) + 1;
  await tell([t.reviewBy], `📅 ${escHtml(actor.name)} перенёс(ла) срок: <b>${escHtml(t.title)}</b>\nНовый срок: ${fmtDue(new Date(entry.to), dueHasTime)}${n > 1 ? ` (${n}-й перенос)` : ""}\nПричина: ${escHtml(entry.reason ?? "—")}`);
}

/**
 * Who checks the task after a save: the delegator stays; a task for oneself has nobody to check it.
 * An edit that does not hand the task over leaves a plain task plain (fixing the title of someone's task is not delegating it).
 */
export function reviewerAfterSave(prev: Pick<Task, "reviewBy" | "assigneeId"> | undefined, assigneeId: string, isPrivate: boolean, me: string) {
  if (isPrivate) return null;
  const reviewer = prev ? prev.reviewBy ?? (prev.assigneeId !== assigneeId ? me : null) : me;
  return reviewer && assigneeId !== reviewer ? reviewer : null;
}
