"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { client, clientChat, user } from "@/db/schema";
import { requireRole, requireUser, requireWriter } from "@/lib/auth/session";
import { BotTokenConflict, checkStatus, getSetting, setSetting } from "@/lib/settings/store";
import { checkTelegram } from "@/lib/integrations/telegram";
import { audit } from "@/server/activity";
import { clientInScope, ownerScope } from "@/server/scope";
import { getChat } from "./queries";

type R = { ok: boolean; error?: string; message?: string; fieldErrors?: Record<string, string>; status?: ReturnType<typeof checkStatus> };

async function visible(me: { id: string; role: string }, chatId: string) {
  return !!(await getChat(chatId, await ownerScope(me)));
}

export async function sendChatMessage(chatId: string, text: string, documentId?: string | null): Promise<R> {
  const me = await requireWriter();
  if (!(await visible(me, chatId))) return { ok: false, error: "Чат не найден" };
  const t = text.trim();
  if (!t && !documentId) return { ok: false, error: "Пустое сообщение" };
  if (documentId && !(await (await import("@/server/scope")).documentInScope(me, documentId))) return { ok: false, error: "Нет доступа к этому файлу" };
  if (t.length > 4000) return { ok: false, error: "Слишком длинное сообщение" };
  try {
    const { sendToClient } = await import("./bot");
    await sendToClient(chatId, t, me.id, documentId ?? null);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  revalidatePath("/chats", "layout");
  return { ok: true };
}

export async function markChatRead(chatId: string): Promise<R> {
  const me = await requireUser();
  if (me.role === "observer") return { ok: true };
  if (!(await visible(me, chatId))) return { ok: false };
  await db.update(clientChat).set({ unread: 0 }).where(eq(clientChat.id, chatId));
  revalidatePath("/chats", "layout");
  return { ok: true };
}

export async function linkChatClient(chatId: string, clientId: string | null): Promise<R> {
  const me = await requireWriter();
  if (!(await visible(me, chatId))) return { ok: false, error: "Чат не найден" };
  if (clientId) {
    const [c] = await db.select({ id: client.id }).from(client).where(and(eq(client.id, clientId), isNull(client.deletedAt)));
    if (!c || !(await clientInScope(me, clientId))) return { ok: false, error: "Клиент не найден" };
  }
  await db.update(clientChat).set({ clientId }).where(eq(clientChat.id, chatId));
  revalidatePath("/chats", "layout");
  return { ok: true, message: clientId ? "Чат привязан к клиенту" : "Чат отвязан" };
}

export async function setChatState(chatId: string, patch: { status?: "open" | "closed"; assigneeId?: string | null }): Promise<R> {
  const me = await requireWriter();
  if (!(await visible(me, chatId))) return { ok: false, error: "Чат не найден" };
  const p = z.object({ status: z.enum(["open", "closed"]).optional(), assigneeId: z.string().min(1).nullable().optional() }).parse(patch);
  if (p.assigneeId) {
    const [u] = await db.select({ id: user.id, role: user.role, banned: user.banned }).from(user).where(eq(user.id, p.assigneeId));
    if (!u || u.banned || u.role === "observer") return { ok: false, error: "Этому сотруднику нельзя поручить чат" };
  }
  await db.update(clientChat).set(p).where(eq(clientChat.id, chatId));
  revalidatePath("/chats", "layout");
  return { ok: true, message: p.status === "closed" ? "Чат закрыт" : p.status === "open" ? "Чат открыт" : "Ответственный назначен" };
}

const TOKEN_RE = /^\d{6,12}:[A-Za-z0-9_-]{30,}$/;

export async function saveClientBot(_: unknown, form: FormData): Promise<R> {
  const me = await requireRole("admin");
  const token = String(form.get("token") ?? "").trim() || undefined;
  if (token && !TOKEN_RE.test(token)) return { ok: false, fieldErrors: { token: "Токен вида 123456789:AA… из @BotFather" } };
  const value = {
    enabled: form.get("enabled") === "on", askPhone: form.get("askPhone") === "on",
    greeting: String(form.get("greeting") ?? "").trim().slice(0, 1000) || "Здравствуйте! Напишите ваш вопрос — менеджер ответит здесь же.",
    offHoursReply: String(form.get("offHoursReply") ?? "").trim().slice(0, 1000),
  };
  const current = await getSetting("clientBot");
  const t = token ?? current.secret.token;
  const team = await getSetting("telegram");
  if (t && t === team.secret.token) return { ok: false, fieldErrors: { token: "Нужен отдельный бот — этот токен уже у бота команды" } };
  let status = current.value.lastCheck;
  let names = {};
  if (t) {
    const r = await checkTelegram(t, team.value.proxyUrl);
    status = checkStatus(r.ok, r.message);
    if (r.ok) names = { botUsername: r.username, botName: r.name };
  }
  try {
    await setSetting("clientBot", { ...value, ...names, lastCheck: status }, { token }, me.id);
  } catch (e) {
    if (e instanceof BotTokenConflict) return { ok:false, fieldErrors:{token:e.message} };
    throw e;
  }
  await audit(me.id, "settings.clientBot", "app_setting", "clientBot", { enabled: value.enabled });
  revalidatePath("/settings/integrations");
  return { ok: status?.ok ?? true, status, message: "Сохранено" };
}

export async function removeClientBot(): Promise<R> {
  const me = await requireRole("admin");
  await setSetting("clientBot", { botUsername: undefined, botName: undefined, lastCheck: undefined }, { token: "" }, me.id);
  revalidatePath("/settings/integrations");
  return { ok: true, message: "Бот для клиентов отключён" };
}
