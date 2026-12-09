import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { ADMIN } from "./helpers";

/** The fake Telegram (tests/e2e/fake-telegram.mjs) and the admin's chat in it. */
export const TG = "http://127.0.0.1:3198";
export const TOKEN = "123456789:AAH-test-token-abcdefghijklmnopqrstu";
export const CHAT = 555001;
export const from = { id: CHAT, is_bot: false, first_name: "Админ", username: "admin_tg" };
let msgId = Math.floor(Math.random() * 1e6) + 2_000_000;

export const push = (r: APIRequestContext, update: object) => r.post(`${TG}/test/update`, { data: update });
export const message = (extra: object) => ({ message: { message_id: msgId++, date: Math.floor(Date.now() / 1000), chat: { id: CHAT, type: "private" }, from, ...extra } });
export type Sent = { method: string; message_id?: number; text?: string; chat?: { id: number }; reply_markup?: { inline_keyboard?: { text: string; callback_data?: string }[][] } };
/** A press on an inline button under a bot message. */
export const press = (r: APIRequestContext, data: string, messageId = 1) =>
  push(r, { callback_query: { id: `cb${msgId++}`, from, chat_instance: "x", data, message: { message_id: messageId, chat: { id: CHAT, type: "private" }, date: 0 } } });
export async function sent(r: APIRequestContext) {
  return ((await (await r.get(`${TG}/test/sent`)).json()).result as Sent[]);
}


/** The team bot with its token, and the admin's Telegram linked to CHAT. */
export async function botAndLink(page: Page, request: APIRequestContext) {
  await page.goto("/settings/integrations");
  await page.getByLabel("Токен бота").fill(TOKEN);
  await page.locator("form").filter({ has: page.getByLabel("Токен бота") }).getByRole("button", { name: "Сохранить и проверить" }).click();
  await expect(page.getByText("Бот @ryurik_test_bot на связи.")).toBeVisible({ timeout: 15_000 });
  // Earlier specs link the admin to other chats: start afresh with CHAT.
  await page.goto("/settings");
  const card = page.locator('[data-slot="card"]').filter({ hasText: "Уведомления и приём информации о клиентах через бота" });
  const connect = card.getByRole("button", { name: "Подключить Telegram" });
  const unlink = card.getByRole("button", { name: "Отключить", exact: true });
  await expect(connect.or(unlink)).toBeVisible();
  if (await unlink.isVisible()) {
    page.once("dialog", (d) => void d.accept());
    await unlink.click();
  }
  await card.getByLabel("Ваш пароль для подключения").fill(ADMIN.password);
  await connect.click();
  const href = await page.getByRole("link", { name: /Открыть @ryurik_test_bot/ }).getAttribute("href");
  const code = new URL(href!).searchParams.get("start")!;
  const done = async () => (await sent(request)).filter((m) => m.text?.startsWith("Готово")).length;
  const before = await done();
  await expect(async () => {
    await push(request, message({ text: `/start ${code}`, entities: [{ type: "bot_command", offset: 0, length: 6 }] }));
    await expect.poll(done, { timeout: 4000 }).toBeGreaterThan(before);
  }).toPass({ timeout: 60_000 });
  await page.reload();
  await expect(page.getByText(/Подключён как @admin_tg(?!\d)/)).toBeVisible();
}

