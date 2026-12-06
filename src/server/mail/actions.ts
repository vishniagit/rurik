"use server";

import { revalidatePath } from "next/cache";
import { redis } from "@/lib/redis";
import { billingInScope, clientInScope } from "@/server/scope";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { mailAccount, mailFollowup, mailMessage, mailThread, user } from "@/db/schema";
import { requireRole, requireUser, requireWriter } from "@/lib/auth/session";
import { enqueue, queue } from "@/lib/queue";
import { getSetting, setSetting } from "@/lib/settings/store";
import { audit, logActivity } from "@/server/activity";
import { refreshThread } from "./sync";
import { sendMail } from "./send";
import { documentInScope } from "@/server/scope";
import { canSeeMessage, canSeeThread } from "./access";

type R = { ok: boolean; error?: string; message?: string; fieldErrors?: Record<string, string>; threadId?: string };

export async function markThreadRead(threadId: string, read = true): Promise<R> {
  const me = await requireUser();
  if (me.role === "observer") return { ok: true };
  if (!(await canSeeThread(me, threadId))) return { ok: false, error: "Нет доступа к этой переписке" };
  await db.update(mailMessage).set({ isRead: read }).where(and(eq(mailMessage.threadId, threadId), eq(mailMessage.direction, "in")));
  await refreshThread(threadId);
  revalidatePath("/mail", "layout");
  return { ok: true };
}

export async function setThreadClient(threadId: string, clientId: string | null): Promise<R> {
  const me = await requireWriter();
  if (!(await canSeeThread(me, threadId))) return { ok: false, error: "Нет доступа к этой переписке" };
  if (clientId && !(await clientInScope(me, clientId))) return { ok: false, error: "Нет доступа к этому клиенту" };
  await db.update(mailThread).set({ clientId }).where(eq(mailThread.id, threadId));
  await db.update(mailMessage).set({ clientId }).where(eq(mailMessage.threadId, threadId));
  if (clientId) {
    const [t] = await db.select({ subject: mailThread.subject }).from(mailThread).where(eq(mailThread.id, threadId));
    await logActivity({ clientId, type: "email_in", summary: `Переписка привязана: ${t?.subject ?? ""}`, refType: "mail_thread", refId: threadId, actorId: me.id });
  }
  revalidatePath("/mail", "layout");
  if (clientId) revalidatePath(`/clients/${clientId}`);
  return { ok: true, message: clientId ? "Переписка привязана к клиенту" : "Привязка снята" };
}

export async function archiveThread(threadId: string, archived = true): Promise<R> {
  const me = await requireWriter();
  if (!(await canSeeThread(me, threadId))) return { ok: false, error: "Нет доступа к этой переписке" };
  await db.update(mailThread).set({ archived }).where(eq(mailThread.id, threadId));
  revalidatePath("/mail", "layout");
  return { ok: true, message: archived ? "Переписка в архиве" : "Возвращено во входящие" };
}

const addrList = z.preprocess(
  (v) => (typeof v === "string" ? v.split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean) : []),
  z.array(z.email("Некорректный адрес")).max(50),
);
const sendSchema = z.object({
  accountId: z.uuid("Выберите ящик"),
  to: addrList.refine((a) => a.length > 0, "Укажите получателя"),
  cc: addrList,
  subject: z.string().trim().max(500),
  text: z.string().trim().min(1, "Пустое письмо").max(200_000),
  replyTo: z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional()),
  clientId: z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional()),
  documentIds: z.preprocess((v) => (typeof v === "string" && v ? v.split(",") : []), z.array(z.uuid())),
  /** «Отправить позже»: local Moscow time YYYY-MM-DDTHH:mm. */
  sendAt: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Укажите дату и время").optional()),
  followupDays: z.preprocess((v) => (v === "" || v === undefined || v === "0" ? undefined : v), z.coerce.number().int().min(1).max(60).optional()),
  billingDocId: z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional()),
});

export async function sendMessage(form: FormData): Promise<R> {
  const me = await requireWriter();
  const parsed = sendSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  // The parsed list is what gets attached, so that is what is checked.
  {
    const who = await requireWriter();
    for (const id of parsed.data.documentIds) if (!(await documentInScope(who, id))) return { ok: false, error: "Нет доступа к одному из вложений" };
  }
  const d = parsed.data;
  const [acc] = await db.select({ owner: mailAccount.ownerUserId }).from(mailAccount).where(eq(mailAccount.id, d.accountId));
  if (!acc || (acc.owner && acc.owner !== me.id && me.role !== "admin")) return { ok: false, error: "Нет доступа к этому ящику" };
  if (d.replyTo && !(await canSeeMessage(me, d.replyTo))) return { ok: false, error: "Нет доступа к исходному письму" };
  if (d.clientId && !(await clientInScope(me, d.clientId))) return { ok: false, error: "Нет доступа к этому клиенту" };
  if (d.billingDocId && !(await billingInScope(me, d.billingDocId))) return { ok: false, error: "Нет доступа к этому документу" };
  if (d.sendAt) {
    const at = new Date(`${d.sendAt}:00+03:00`);
    if (at.getTime() <= Date.now() + 60_000) return { ok: false, fieldErrors: { sendAt: "Время уже прошло — укажите будущее или очистите поле" } };
    {
      if (at.getTime() > Date.now() + 90 * 86_400_000) return { ok: false, fieldErrors: { sendAt: "Не дальше чем на 90 дней" } };
      const { scheduleSend } = await import("./workflow");
      await scheduleSend({
        accountId: d.accountId, userId: me.id, sendAt: at,
        payload: { to: d.to.map((address) => ({ address })), cc: d.cc.map((address) => ({ address })), subject: d.subject, text: d.text, replyTo: d.replyTo ?? null, documentIds: d.documentIds, clientId: d.clientId ?? null, followupDays: d.followupDays ?? null, billingDocId: d.billingDocId ?? null },
      });
      revalidatePath("/mail", "layout");
      return { ok: true, message: `Письмо уйдёт ${new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(at)}` };
    }
  }
  // Once SMTP has accepted the letter it is sent, whatever happens to the bookkeeping after: never ask to send it again.
  let delivered = false;
  try {
    const r = await sendMail({
      accountId: d.accountId, to: d.to.map((address) => ({ address })), cc: d.cc.map((address) => ({ address })), subject: d.subject, text: d.text,
      replyToMessageId: d.replyTo, documentIds: d.documentIds, userId: me.id, clientId: d.clientId,
      afterSmtp: async () => {
        delivered = true;
        if (d.billingDocId) await (await import("@/server/billing/service")).markBillingSent(d.billingDocId, me.id).catch((e) => console.error("mark sent", e));
      },
    });
    if (d.followupDays) {
      const { createFollowup } = await import("./workflow");
      await createFollowup(r.threadId, me.id, d.followupDays);
    }
    await redis().hdel(`ryurik:replying:${r.threadId}`, me.id).catch(() => undefined);
    revalidatePath("/mail", "layout");
    if (d.clientId) revalidatePath(`/clients/${d.clientId}`);
    return { ok: true, message: d.followupDays ? `Письмо отправлено. Напомню, если не ответят за ${d.followupDays} дн.` : "Письмо отправлено", threadId: r.threadId };
  } catch (e) {
    if (delivered) {
      revalidatePath("/mail", "layout");
      return { ok: true, message: "Письмо отправлено, но не сохранилось в переписке — оно появится после синхронизации почты. Повторно не отправляйте." };
    }
    return { ok: false, error: `Не удалось отправить: ${(e as Error).message}` };
  }
}

export async function syncMailNow(accountId?: string): Promise<R> {
  await requireUser();
  await enqueue("mail.sync", accountId ? { accountId } : {}, { jobId: `mail-sync-now-${accountId ?? "all"}-${Math.floor(Date.now() / 15000)}` });
  return { ok: true, message: "Проверяем почту — новые письма появятся через несколько секунд" };
}

const mailSettingsSchema = z.object({
  syncIntervalMin: z.coerce.number().int().min(1, "От 1 минуты").max(120, "До 120 минут"),
  loadRemoteImages: z.preprocess((v) => v === "true" || v === "on", z.boolean()),
  autoLinkClients: z.preprocess((v) => v === "true" || v === "on", z.boolean()),
});

export async function saveMailSettings(form: FormData): Promise<R> {
  const me = await requireRole("admin");
  const parsed = mailSettingsSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  await setSetting("mail", parsed.data, {}, me.id);
  await queue().upsertJobScheduler("mail-sync", { every: parsed.data.syncIntervalMin * 60_000 }, { name: "mail.sync", data: {} });
  await audit(me.id, "settings.mail", "app_setting", "mail", parsed.data);
  revalidatePath("/settings/mail");
  return { ok: true, message: "Настройки почты сохранены" };
}

export async function getMailSettings() {
  await requireUser();
  return (await getSetting("mail")).value;
}

// ---------------- Scheduled mail, follow-ups, shared-mailbox workflow ----------------
export async function cancelScheduled(id: string): Promise<R> {
  const me = await requireWriter();
  const { cancelOutbox } = await import("./workflow");
  const ok = await cancelOutbox(id, me.id);
  revalidatePath("/mail", "layout");
  return ok ? { ok: true, message: "Отправка отменена" } : { ok: false, error: "Письмо уже отправлено или отменено" };
}

export async function cancelFollowup(threadId: string): Promise<R> {
  const me = await requireWriter();
  if (!(await canSeeThread(me, threadId))) return { ok: false, error: "Нет доступа к этой переписке" };
  await db.update(mailFollowup).set({ status: "cancelled" }).where(and(eq(mailFollowup.threadId, threadId), eq(mailFollowup.status, "waiting")));
  revalidatePath(`/mail/${threadId}`);
  return { ok: true, message: "Напоминание снято" };
}

export async function setFollowup(threadId: string, days: number): Promise<R> {
  const me = await requireWriter();
  if (!(await canSeeThread(me, threadId))) return { ok: false, error: "Нет доступа к этой переписке" };
  const n = z.number().int().min(1).max(60).safeParse(days);
  if (!n.success) return { ok: false, error: "От 1 до 60 дней" };
  const { createFollowup } = await import("./workflow");
  await createFollowup(threadId, me.id, n.data);
  revalidatePath(`/mail/${threadId}`);
  return { ok: true, message: `Напомню, если не ответят за ${n.data} дн.` };
}

export async function setThreadAssignee(threadId: string, userId: string | null): Promise<R> {
  const me = await requireWriter();
  if (!(await canSeeThread(me, threadId))) return { ok: false, error: "Нет доступа к этой переписке" };
  if (userId) {
    const [u] = await db.select({ id: user.id, name: user.name, role: user.role, banned: user.banned }).from(user).where(eq(user.id, userId));
    if (!u || u.banned || u.role === "observer") return { ok: false, error: "Этому сотруднику нельзя поручить переписку" };
    if (!(await canSeeThread({ id: u.id, role: u.role ?? "manager" }, threadId))) return { ok: false, error: "У сотрудника нет доступа к этому ящику" };
  }
  const [t] = await db.update(mailThread).set({ assigneeId: userId, status: "open" }).where(eq(mailThread.id, threadId)).returning({ subject: mailThread.subject });
  if (userId && userId !== me.id) {
    const { notifyUsers } = await import("@/server/notify");
    const { escHtml } = await import("@/lib/html");
    await notifyUsers([userId], "assigned", `✉️ ${escHtml(me.name)} передал(а) вам переписку «${escHtml(t?.subject || "(без темы)")}»`, `/mail/${threadId}`).catch(() => undefined);
  }
  revalidatePath("/mail", "layout");
  return { ok: true, message: userId ? "Ответственный назначен" : "Ответственный снят" };
}

export async function setThreadStatus(threadId: string, status: "open" | "closed"): Promise<R> {
  const me = await requireWriter();
  if (!(await canSeeThread(me, threadId))) return { ok: false, error: "Нет доступа к этой переписке" };
  const st = z.enum(["open", "closed"]).parse(status);
  await db.update(mailThread).set({ status: st }).where(eq(mailThread.id, threadId));
  if (st === "closed") await db.update(mailFollowup).set({ status: "cancelled" }).where(and(eq(mailFollowup.threadId, threadId), eq(mailFollowup.status, "waiting")));
  revalidatePath("/mail", "layout");
  return { ok: true, message: st === "closed" ? "Переписка закрыта" : "Переписка снова открыта" };
}

/** Presence: «Мария сейчас пишет ответ» — one small hash per thread, entries expire by themselves. */
export async function replyHeartbeat(threadId: string, typing: boolean): Promise<{ others: string[] }> {
  const me = await requireUser();
  if (!z.uuid().safeParse(threadId).success || !(await canSeeThread(me, threadId))) return { others: [] };
  const r = redis();
  const key = `ryurik:replying:${threadId}`;
  const now = Date.now();
  try {
    if (typing && me.role !== "observer") await r.hset(key, me.id, JSON.stringify({ name: me.name, until: now + 45_000 }));
    else await r.hdel(key, me.id);
    await r.expire(key, 120);
    const all = await r.hgetall(key);
    return {
      others: Object.entries(all).flatMap(([uid, v]) => {
        if (uid === me.id) return [];
        try {
          const x = JSON.parse(v) as { name: string; until: number };
          return x.until > now ? [x.name] : [];
        } catch {
          return [];
        }
      }),
    };
  } catch {
    return { others: [] };
  }
}
