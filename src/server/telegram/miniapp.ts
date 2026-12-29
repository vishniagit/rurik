import { InlineKeyboard, type Api, type Bot } from "grammy";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { telegramAccount } from "@/db/schema";
import { appLink } from "@/server/notify";

/** Clear old per-chat Mini App links when the team bot starts or a user links their account. */
export async function syncMenuButtons(api: Api, onlyUserId?: string) {
  const rows = await db.select({ chatId: telegramAccount.chatId }).from(telegramAccount)
    .where(onlyUserId ? eq(telegramAccount.userId, onlyUserId) : undefined);
  for (const r of rows) {
    await api.setChatMenuButton({ chat_id: r.chatId, menu_button: { type: "default" } })
      .catch(() => console.warn("Telegram: кнопка меню не обновлена."));
  }
}

/** Keep the old command as an alias. Both open the CRM with its regular sign-in flow. */
export function registerCrmLink(b: Bot) {
  b.command(["app", "m"], (ctx) => {
    const url = appLink("/dashboard");
    if (url.startsWith("https://")) {
      return ctx.reply("Рюрик · CRM", { reply_markup: new InlineKeyboard().url("Открыть CRM", url) });
    }
    return ctx.reply(`Открыть CRM в браузере: ${url}`);
  });
}
