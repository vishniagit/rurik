"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { DEFAULT_TG_PREFS, telegramAccount, telegramLinkCode } from "@/db/schema";
import { requireRole, requireUser } from "@/lib/auth/session";
import { enqueue } from "@/lib/queue";
import { getSetting, setSetting } from "@/lib/settings/store";
import { audit } from "@/server/activity";

type R = { ok: boolean; error?: string; message?: string; url?: string };

export async function createTelegramLink(): Promise<R> {
  const me = await requireUser();
  const tg = await getSetting("telegram");
  if (!tg.secret.token || !tg.value.botUsername) return { ok: false, error: "Бот ещё не настроен администратором (Настройки → Подключения)" };
  const code = randomBytes(12).toString("base64url");
  await db.delete(telegramLinkCode).where(eq(telegramLinkCode.userId, me.id));
  await db.insert(telegramLinkCode).values({ code, userId: me.id, expiresAt: new Date(Date.now() + 15 * 60_000) });
  return { ok: true, url: `https://t.me/${tg.value.botUsername}?start=${code}` };
}

export async function unlinkTelegram(): Promise<R> {
  const me = await requireUser();
  await db.delete(telegramAccount).where(eq(telegramAccount.userId, me.id));
  revalidatePath("/settings");
  return { ok: true, message: "Telegram отключён" };
}

const prefsSchema = z.object({
  newEmail: z.boolean(), inbox: z.boolean(), assigned: z.boolean(), taskReminders: z.boolean(), eventReminders: z.boolean(), digest: z.boolean(),
  digestHour: z.number().int().min(5).max(12), money: z.boolean().optional(), automations: z.boolean().optional(),
});

export async function saveTelegramPrefs(prefs: unknown): Promise<R> {
  const me = await requireUser();
  const parsed = prefsSchema.safeParse(prefs);
  if (!parsed.success) return { ok: false, error: "Неверные настройки" };
  await db.update(telegramAccount).set({ prefs: { ...DEFAULT_TG_PREFS, ...parsed.data } }).where(eq(telegramAccount.userId, me.id));
  revalidatePath("/settings");
  return { ok: true, message: "Уведомления сохранены" };
}

export async function sendTestTelegram(): Promise<R> {
  const me = await requireUser();
  const [acc] = await db.select().from(telegramAccount).where(eq(telegramAccount.userId, me.id));
  if (!acc) return { ok: false, error: "Telegram не подключён" };
  await enqueue("telegram.notify", { userId: me.id, text: "✅ Тестовое уведомление из Рюрика. Всё работает!" });
  return { ok: true, message: "Отправили — проверьте Telegram" };
}

const tgSettingsSchema = z.object({
  intakeEnabled: z.boolean(), transcribeVoice: z.boolean(), voiceCommands: z.boolean(), whisperModel: z.enum(["base", "small", "medium"]), whisperDevice: z.enum(["cpu", "gpu"]),
});

export async function saveTelegramSettings(v: unknown): Promise<R> {
  const me = await requireRole("admin");
  const parsed = tgSettingsSchema.safeParse(v);
  if (!parsed.success) return { ok: false, error: "Неверные настройки" };
  await setSetting("telegram", parsed.data, {}, me.id);
  await audit(me.id, "settings.telegram", "app_setting", "telegram", parsed.data);
  revalidatePath("/settings/telegram");
  return { ok: true, message: "Настройки Telegram сохранены" };
}
