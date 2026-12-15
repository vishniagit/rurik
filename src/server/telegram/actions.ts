"use server";

import { randomBytes } from "node:crypto";
import QRCode from "qrcode";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { DEFAULT_TG_PREFS, telegramAccount, telegramLinkCode, session, user } from "@/db/schema";
import { auth } from "@/lib/auth";
import { requireRole, requireUser } from "@/lib/auth/session";
import { redis } from "@/lib/redis";
import { dropTelegram, dropTelegramCodes } from "./revoke";
import { enqueue } from "@/lib/queue";
import { getSetting, setSetting } from "@/lib/settings/store";
import { audit } from "@/server/activity";

type R = { ok: boolean; error?: string; message?: string; url?: string };

export async function createTelegramLink(password: string): Promise<R> {
  const me = await requireUser();
  // A linked Telegram can sign in, so linking one asks for the password (an unattended screen is not enough).
  const tries = `ryurik:tg:linktry:${me.id}`;
  const n = await redis().incr(tries);
  if (n === 1) await redis().expire(tries, 900);
  if (n > 10) return { ok: false, error: "Слишком много попыток. Подождите 15 минут." };
  try {
    await auth.api.verifyPassword({ headers: await headers(), body: { password: String(password ?? "") } });
  } catch {
    return { ok: false, error: "Неверный пароль" };
  }
  await redis().del(tries);
  const tg = await getSetting("telegram");
  if (!tg.secret.token || !tg.value.botUsername) return { ok: false, error: "Бот ещё не настроен администратором (Настройки → Подключения)" };
  const code = randomBytes(12).toString("base64url");
  await db.delete(telegramLinkCode).where(eq(telegramLinkCode.userId, me.id));
  await db.insert(telegramLinkCode).values({ code, userId: me.id, expiresAt: new Date(Date.now() + 15 * 60_000) });
  return { ok: true, url: `https://t.me/${tg.value.botUsername}?start=${code}` };
}

export async function unlinkTelegram(): Promise<R> {
  const me = await requireUser();
  await dropTelegram(me.id);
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
  intakeEnabled: z.boolean(), transcribeVoice: z.boolean(), voiceCommands: z.boolean(), webLogin: z.boolean(), whisperModel: z.enum(["base", "small", "medium"]), whisperDevice: z.enum(["cpu", "gpu"]),
  groupReaders: z.record(z.string().regex(/^-[1-9]\d{0,15}$/),z.array(z.string().min(1).max(128)).max(500)).optional(),
  groupVoice: z.boolean().optional(),
  manualGroupIds: z.array(z.string().regex(/^-[1-9]\d{0,15}$/)).max(50).optional(),
  intakeGroupIds: z.array(z.string().regex(/^-[1-9]\d{0,15}$/, "Вставьте числовой ID группы со знаком минус"))
    .max(50, "Можно указать до 50 групп").transform((ids) => [...new Set(ids)]).optional(),
});

export async function saveTelegramSettings(v: unknown): Promise<R> {
  const me = await requireRole("admin");
  const parsed = tgSettingsSchema.safeParse(v);
  if (!parsed.success) {
    const issue = parsed.error.issues.find((issue) => issue.path[0] === "intakeGroupIds");
    return { ok: false, error: issue?.message ?? "Неверные настройки" };
  }
  await setSetting("telegram", parsed.data, {}, me.id);
  await audit(me.id, "settings.telegram", "app_setting", "telegram", parsed.data);
  revalidatePath("/settings/telegram");
  return { ok: true, message: "Настройки Telegram сохранены" };
}

/** An invitation for a colleague: opening it in Telegram links that account to their Рюрик user. */
export async function createTelegramInvite(userId: string): Promise<R & { qr?: string }> {
  const me = await requireRole("admin");
  const tg = await getSetting("telegram");
  if (!tg.secret.token || !tg.value.botUsername) return { ok: false, error: "Сначала подключите бота: Настройки → Ключи и домен" };
  const [u] = await db.select({ id: user.id, banned: user.banned }).from(user).where(eq(user.id, userId));
  if (!u || u.banned) return { ok: false, error: "Пользователь не найден или отключён" };
  const code = `inv${randomBytes(18).toString("base64url")}`;
  await db.delete(telegramLinkCode).where(eq(telegramLinkCode.userId, userId));
  await db.insert(telegramLinkCode).values({ code, userId, expiresAt: new Date(Date.now() + 72 * 3_600_000) });
  await audit(me.id, "user.telegram_invite", "user", userId, {});
  revalidatePath("/settings/users");
  const url = `https://t.me/${tg.value.botUsername}?start=${code}`;
  return { ok: true, url, qr: await QRCode.toDataURL(url, { margin: 1, width: 240 }) };
}

/** For a lost phone or a wrong person: the link and any pending invitation stop working, sessions are closed. */
export async function unlinkUserTelegram(userId: string): Promise<R> {
  const me = await requireRole("admin");
  await dropTelegram(userId);
  if (userId !== me.id) await db.delete(session).where(eq(session.userId, userId));
  await audit(me.id, "user.telegram_unlink", "user", userId, {});
  revalidatePath("/settings/users");
  return { ok: true, message: userId === me.id ? "Telegram отвязан" : "Telegram отвязан, открытые входы закрыты" };
}

export async function revokeTelegramInvite(userId: string): Promise<R> {
  const me = await requireRole("admin");
  await dropTelegramCodes(userId);
  await audit(me.id, "user.telegram_invite_revoke", "user", userId, {});
  revalidatePath("/settings/users");
  return { ok: true, message: "Приглашение отозвано" };
}
