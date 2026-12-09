"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { and, eq, or, isNull } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { requireRole, requireUser } from "@/lib/auth/session";
import { db } from "@/db";
import { telegramAccount, user as userTable } from "@/db/schema";
import { dropTelegram, dropTelegramCodes } from "@/server/telegram/revoke";
import {
  canRemoveAdmin, changePasswordSchema, createUserSchema, generatePassword, nameSchema, roleSchema,
  toFieldErrors, type FieldErrors,
} from "@/lib/validation/users";

export type ActionResult<T = undefined> =
  | { ok: true; message?: string; data?: T }
  | { ok: false; error?: string; fieldErrors?: FieldErrors };

function apiError(e: unknown, fallback: string): string {
  const msg = (e as { body?: { message?: string }; message?: string })?.body?.message ?? (e as Error)?.message;
  if (msg && /already exists|already in use/i.test(msg)) return "Пользователь с таким email уже есть";
  if (msg && /invalid password/i.test(msg)) return "Текущий пароль неверный";
  return fallback;
}

async function activeAdminIds(): Promise<string[]> {
  const rows = await db
    .select({ id: userTable.id })
    .from(userTable)
    .where(and(eq(userTable.role, "admin"), or(eq(userTable.banned, false), isNull(userTable.banned))));
  return rows.map((r) => r.id);
}

// ---------- Profile ----------
export async function updateProfileName(_: unknown, form: FormData): Promise<ActionResult> {
  await requireUser();
  const parsed = nameSchema.safeParse(form.get("name"));
  if (!parsed.success) return { ok: false, fieldErrors: { name: parsed.error.issues[0].message } };
  await auth.api.updateUser({ headers: await headers(), body: { name: parsed.data } });
  revalidatePath("/", "layout");
  return { ok: true, message: "Имя сохранено" };
}

export async function changeOwnPassword(_: unknown, form: FormData): Promise<ActionResult> {
  await requireUser();
  const parsed = changePasswordSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, fieldErrors: toFieldErrors(parsed.error) };
  try {
    await auth.api.changePassword({
      headers: await headers(),
      body: { currentPassword: parsed.data.currentPassword, newPassword: parsed.data.newPassword, revokeOtherSessions: true },
    });
  } catch (e) {
    return { ok: false, fieldErrors: { currentPassword: apiError(e, "Не удалось сменить пароль") } };
  }
  const me = await requireUser();
  await dropTelegramCodes(me.id);
  const [linked] = await db.select({ id: telegramAccount.userId }).from(telegramAccount).where(eq(telegramAccount.userId, me.id));
  return { ok: true, message: `Пароль изменён. Другие устройства вышли из аккаунта.${linked ? " Telegram остаётся привязанным — если подозреваете чужой доступ, отключите его ниже." : ""}` };
}

// ---------- Users (admin) ----------
export async function createUser(_: unknown, form: FormData): Promise<ActionResult<{ password: string }>> {
  await requireRole("admin");
  const raw = Object.fromEntries(form);
  const password = typeof raw.password === "string" && raw.password ? raw.password : generatePassword();
  const parsed = createUserSchema.safeParse({ ...raw, password });
  if (!parsed.success) return { ok: false, fieldErrors: toFieldErrors(parsed.error) };
  try {
    await auth.api.createUser({ headers: await headers(), body: parsed.data });
  } catch (e) {
    return { ok: false, fieldErrors: { email: apiError(e, "Не удалось создать пользователя") } };
  }
  revalidatePath("/settings/users");
  return { ok: true, message: "Пользователь создан", data: { password } };
}

export async function setUserRole(userId: string, role: string): Promise<ActionResult> {
  const me = await requireRole("admin");
  const parsed = roleSchema.safeParse(role);
  if (!parsed.success) return { ok: false, error: "Неизвестная роль" };
  if (parsed.data !== "admin" && !canRemoveAdmin(await activeAdminIds(), userId)) {
    return { ok: false, error: "Нельзя понизить последнего администратора" };
  }
  await auth.api.setRole({ headers: await headers(), body: { userId, role: parsed.data } });
  revalidatePath("/settings/users");
  if (userId === me.id && parsed.data !== "admin") revalidatePath("/", "layout");
  return { ok: true, message: "Роль изменена" };
}

export async function setUserActive(userId: string, active: boolean): Promise<ActionResult> {
  const me = await requireRole("admin");
  const h = await headers();
  if (!active) {
    if (userId === me.id) return { ok: false, error: "Нельзя отключить себя" };
    const [target] = await db.select({ role: userTable.role }).from(userTable).where(eq(userTable.id, userId));
    if (target?.role === "admin" && !canRemoveAdmin(await activeAdminIds(), userId)) {
      return { ok: false, error: "Нельзя отключить последнего администратора" };
    }
    await auth.api.banUser({ headers: h, body: { userId, banReason: "Отключён администратором" } });
    await dropTelegramCodes(userId);
  } else {
    await auth.api.unbanUser({ headers: h, body: { userId } });
  }
  revalidatePath("/settings/users");
  return { ok: true, message: active ? "Пользователь включён" : "Пользователь отключён" };
}

export async function resetUserPassword(userId: string): Promise<ActionResult<{ password: string }>> {
  await requireRole("admin");
  const password = generatePassword();
  const h = await headers();
  await auth.api.setUserPassword({ headers: h, body: { userId, newPassword: password } });
  await auth.api.revokeUserSessions({ headers: h, body: { userId } });
  // A reset means «somebody else may have had access»: Telegram sign-in goes too.
  await dropTelegram(userId);
  revalidatePath("/settings/users");
  return { ok: true, message: "Пароль сброшен, Telegram отвязан", data: { password } };
}

/** Hand over everything a person was responsible for (on leave or after deactivation). */
export async function transferUserWork(fromId: string, toId: string): Promise<ActionResult> {
  const me = await requireRole("admin");
  if (!fromId || !toId || fromId === toId) return { ok: false, error: "Выберите другого сотрудника" };
  const [to] = await db.select({ id: userTable.id, name: userTable.name, role: userTable.role, banned: userTable.banned }).from(userTable).where(eq(userTable.id, toId));
  if (!to || to.banned) return { ok: false, error: "Сотрудник не найден или отключён" };
  if (to.role === "observer") return { ok: false, error: "Наблюдателю нельзя передать дела" };
  const { client, deal, task, mailThread, pipelineStage, clientChat, mailFollowup, consultation, calendarEvent } = await import("@/db/schema");
  const { inArray, sql } = await import("drizzle-orm");
  const r = await db.transaction(async (tx) => {
    const clients = await tx.update(client).set({ ownerId: toId }).where(and(eq(client.ownerId, fromId), isNull(client.deletedAt))).returning({ id: client.id });
    const openStages = tx.select({ id: pipelineStage.id }).from(pipelineStage).where(eq(pipelineStage.kind, "open"));
    const deals = await tx.update(deal).set({ ownerId: toId }).where(and(eq(deal.ownerId, fromId), isNull(deal.deletedAt), inArray(deal.stageId, openStages))).returning({ id: deal.id });
    // Personal tasks stay with their owner: nobody else may see them.
    // The new person has not said «Принял» yet; a task delegated to them by themselves needs no review.
    const tasks = await tx.update(task).set({ assigneeId: toId, ackAt: null, reviewBy: sql`nullif(${task.reviewBy}, ${toId})` })
      .where(and(eq(task.assigneeId, fromId), inArray(task.status, ["open", "review"]), eq(task.isPrivate, false))).returning({ id: task.id });
    // Results waiting for the person who leaves are checked by the new one.
    await tx.update(task).set({ reviewBy: sql`case when ${task.assigneeId} = ${toId} then null else ${toId} end` })
      .where(and(eq(task.reviewBy, fromId), inArray(task.status, ["open", "review"])));
    // A result that now has nobody to check it (it came back to its own author) counts as accepted.
    await tx.update(task).set({ status: "done", completedAt: new Date() }).where(and(eq(task.status, "review"), isNull(task.reviewBy)));
    const threads = await tx.update(mailThread).set({ assigneeId: toId }).where(and(eq(mailThread.assigneeId, fromId), sql`${mailThread.status} = 'open'`)).returning({ id: mailThread.id });
    const chats = await tx.update(clientChat).set({ assigneeId: toId }).where(and(eq(clientChat.assigneeId, fromId), sql`${clientChat.status} = 'open'`)).returning({ id: clientChat.id });
    await tx.update(mailFollowup).set({ userId: toId }).where(and(eq(mailFollowup.userId, fromId), sql`${mailFollowup.status} = 'waiting'`));
    const sessions = await tx.update(consultation).set({ consultantId: toId }).where(and(eq(consultation.consultantId, fromId), eq(consultation.status, "planned")))
      .returning({ eventId: consultation.calendarEventId });
    const eventIds = sessions.map((s) => s.eventId).filter((x): x is string => !!x);
    if (eventIds.length) await tx.update(calendarEvent).set({ attendeeIds: sql`array_replace(${calendarEvent.attendeeIds}, ${fromId}, ${toId})` }).where(inArray(calendarEvent.id, eventIds));
    return { clients: clients.length, deals: deals.length, tasks: tasks.length, threads: threads.length + chats.length, consultations: sessions.length };
  });
  const { audit } = await import("@/server/activity");
  await audit(me.id, "user.transfer", "user", fromId, { to: toId, ...r });
  const { notifyUsers } = await import("@/server/notify");
  const { escHtml } = await import("@/lib/html");
  await notifyUsers([toId], "assigned", `📦 ${escHtml(me.name)} передал(а) вам дела: клиентов ${r.clients}, сделок ${r.deals}, задач ${r.tasks}, переписок ${r.threads}, консультаций ${r.consultations}`, "/tasks").catch(() => undefined);
  revalidatePath("/", "layout");
  return { ok: true, message: `Передано ${to.name}: клиентов ${r.clients}, сделок ${r.deals}, задач ${r.tasks}, переписок ${r.threads}, консультаций ${r.consultations}` };
}
