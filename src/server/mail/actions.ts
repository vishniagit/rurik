"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { mailAccount, mailMessage, mailThread } from "@/db/schema";
import { requireRole, requireUser } from "@/lib/auth/session";
import { enqueue, queue } from "@/lib/queue";
import { getSetting, setSetting } from "@/lib/settings/store";
import { audit, logActivity } from "@/server/activity";
import { refreshThread } from "./sync";
import { sendMail } from "./send";
import { canSeeMessage, canSeeThread } from "./access";

type R = { ok: boolean; error?: string; message?: string; fieldErrors?: Record<string, string>; threadId?: string };

export async function markThreadRead(threadId: string, read = true): Promise<R> {
  const me = await requireUser();
  if (!(await canSeeThread(me, threadId))) return { ok: false, error: "Нет доступа к этой переписке" };
  await db.update(mailMessage).set({ isRead: read }).where(and(eq(mailMessage.threadId, threadId), eq(mailMessage.direction, "in")));
  await refreshThread(threadId);
  revalidatePath("/mail", "layout");
  return { ok: true };
}

export async function setThreadClient(threadId: string, clientId: string | null): Promise<R> {
  const me = await requireUser();
  if (!(await canSeeThread(me, threadId))) return { ok: false, error: "Нет доступа к этой переписке" };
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
  const me = await requireUser();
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
});

export async function sendMessage(form: FormData): Promise<R> {
  const me = await requireUser();
  const parsed = sendSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  const d = parsed.data;
  const [acc] = await db.select({ owner: mailAccount.ownerUserId }).from(mailAccount).where(eq(mailAccount.id, d.accountId));
  if (!acc || (acc.owner && acc.owner !== me.id && me.role !== "admin")) return { ok: false, error: "Нет доступа к этому ящику" };
  if (d.replyTo && !(await canSeeMessage(me, d.replyTo))) return { ok: false, error: "Нет доступа к исходному письму" };
  try {
    const r = await sendMail({
      accountId: d.accountId, to: d.to.map((address) => ({ address })), cc: d.cc.map((address) => ({ address })), subject: d.subject, text: d.text,
      replyToMessageId: d.replyTo, documentIds: d.documentIds, userId: me.id, clientId: d.clientId,
    });
    revalidatePath("/mail", "layout");
    if (d.clientId) revalidatePath(`/clients/${d.clientId}`);
    return { ok: true, message: "Письмо отправлено", threadId: r.threadId };
  } catch (e) {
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
