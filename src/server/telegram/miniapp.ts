import { InlineKeyboard, type Api, type Bot, type Context } from "grammy";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { telegramAccount, user } from "@/db/schema";
import { appLink } from "@/server/notify";
import type { BotUser } from "./extra";

/** Telegram opens Mini Apps only from an HTTPS address — until Рюрик has its domain, the app opens in the browser. */
export function miniAppUrl() {
  return /^https:\/\//.test(process.env.APP_URL ?? "") ? appLink("/m") : null;
}

/**
 * The «Рюрик» button next to the message field opens the leader app — for admins (the app is theirs);
 * everyone else keeps Telegram's default menu. Called when the bot starts and when an account is linked.
 */
export async function syncMenuButtons(api: Api, onlyUserId?: string) {
  const url = miniAppUrl();
  const rows = await db.select({ chatId: telegramAccount.chatId, role: user.role, banned: user.banned })
    .from(telegramAccount).innerJoin(user, eq(user.id, telegramAccount.userId))
    .where(onlyUserId ? eq(telegramAccount.userId, onlyUserId) : undefined);
  for (const r of rows) {
    const app = url && r.role === "admin" && !r.banned;
    await api.setChatMenuButton({ chat_id: r.chatId, menu_button: app ? { type: "web_app", text: "Рюрик", web_app: { url } } : { type: "default" } })
      .catch((e) => console.error("setChatMenuButton failed", (e as Error).message));
  }
}

/** /app — the leader app: a Mini App button over HTTPS, otherwise a plain link for the browser. */
export function registerMiniApp(b: Bot, me: (ctx: Context) => BotUser) {
  b.command(["app", "m"], async (ctx) => {
    const u = me(ctx);
    if (u.role !== "admin") return void ctx.reply(`Приложение руководителя доступно руководителю. Полная версия Рюрика: ${appLink("/dashboard")}`);
    const url = miniAppUrl();
    if (url) return void ctx.reply("Приложение руководителя: сегодня, задачи, календарь и клиенты.", { reply_markup: new InlineKeyboard().webApp("📱 Открыть Рюрик", url) });
    return void ctx.reply(`Приложение руководителя открывается в браузере телефона: ${appLink("/m")}\n\nКнопка прямо в Telegram появится, когда у Рюрика будет HTTPS-адрес (Настройки → Интеграции → Домен).`);
  });
}
