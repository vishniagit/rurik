"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { calendarSync, calendarSyncItem } from "@/db/schema";
import { requireWriter as requireUser } from "@/lib/auth/session";
import { decryptSecret, encryptSecret } from "@/lib/secrets";
import { davErrorMessage, listRemoteCalendars, syncUserCalendar } from "./caldav";

type R<T = undefined> = { ok: boolean; error?: string; message?: string; data?: T };

const connectSchema = z.object({
  serverUrl: z.string().trim().url("Адрес вида https://…").max(500),
  username: z.string().trim().min(1, "Логин").max(200),
  password: z.string().max(300).optional(),
});

/** Check credentials, remember them, return the calendars to choose from. */
export async function connectCaldav(input: unknown): Promise<R<{ calendars: { url: string; name: string }[] }>> {
  const me = await requireUser();
  const p = connectSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message };
  const [cur] = await db.select().from(calendarSync).where(eq(calendarSync.userId, me.id));
  const sameTarget = !!cur && cur.serverUrl === p.data.serverUrl && cur.username === p.data.username;
  // The saved password is only reused for the very same server and login.
  const password = p.data.password || (sameTarget ? decryptSecret(cur.passwordEnc) : "");
  if (!password) return { ok: false, error: "Введите пароль приложения" };
  try {
    const calendars = await listRemoteCalendars(p.data.serverUrl, p.data.username, password);
    if (!calendars.length) return { ok: false, error: "Календарей не найдено" };
    const changed = !cur || cur.serverUrl !== p.data.serverUrl || cur.username !== p.data.username;
    await db.insert(calendarSync).values({ userId: me.id, serverUrl: p.data.serverUrl, username: p.data.username, passwordEnc: encryptSecret(password), enabled: false })
      .onConflictDoUpdate({ target: calendarSync.userId, set: { serverUrl: p.data.serverUrl, username: p.data.username, passwordEnc: encryptSecret(password), ...(changed ? { calendarUrl: null, enabled: false } : {}) } });
    if (changed) await db.delete(calendarSyncItem).where(eq(calendarSyncItem.userId, me.id));
    revalidatePath("/settings");
    return { ok: true, data: { calendars } };
  } catch (e) {
    return { ok: false, error: davErrorMessage(e) };
  }
}

export async function chooseCaldavCalendar(url: string, name: string): Promise<R> {
  const me = await requireUser();
  const [cur] = await db.select().from(calendarSync).where(eq(calendarSync.userId, me.id));
  if (!cur) return { ok: false, error: "Сначала подключитесь" };
  const cals = await listRemoteCalendars(cur.serverUrl, cur.username, decryptSecret(cur.passwordEnc)).catch(() => []);
  const found = cals.find((c) => c.url === url);
  if (!found) return { ok: false, error: "Календарь не найден" };
  if (cur.calendarUrl !== url) await db.delete(calendarSyncItem).where(eq(calendarSyncItem.userId, me.id));
  await db.update(calendarSync).set({ calendarUrl: found.url, calendarName: (name || found.name).slice(0, 200), enabled: true }).where(eq(calendarSync.userId, me.id));
  return syncCaldavNow();
}

export async function syncCaldavNow(): Promise<R> {
  const me = await requireUser();
  try {
    const s = await syncUserCalendar(me.id);
    revalidatePath("/settings");
    revalidatePath("/calendar");
    if ("skipped" in s) return { ok: false, error: s.skipped === "busy" ? "Синхронизация уже идёт — попробуйте через минуту" : "Синхронизация не настроена" };
    return { ok: true, message: `Синхронизировано: получено ${s.pulled + s.updatedLocal}, отправлено ${s.pushed + s.updatedRemote}` };
  } catch (e) {
    revalidatePath("/settings");
    return { ok: false, error: davErrorMessage(e) };
  }
}

export async function disconnectCaldav(): Promise<R> {
  const me = await requireUser();
  await db.delete(calendarSync).where(eq(calendarSync.userId, me.id));
  await db.delete(calendarSyncItem).where(eq(calendarSyncItem.userId, me.id));
  revalidatePath("/settings");
  return { ok: true, message: "Синхронизация отключена. События, уже перенесённые в календари, остаются." };
}
