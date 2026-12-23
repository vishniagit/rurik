import { expect, test, type APIRequestContext } from "@playwright/test";
import { ADMIN, login } from "./helpers";

const TG = "http://127.0.0.1:3198";
const TOKEN = "123456789:AAH-test-token-abcdefghijklmnopqrstu";
const CHAT = 555001;
const from = { id: CHAT, is_bot: false, first_name: "Админ", username: "admin_tg" };
let msgId = 1;

const push = (r: APIRequestContext, update: object) => r.post(`${TG}/test/update`, { data: update });
const message = (extra: object) => ({ message: { message_id: msgId++, date: Math.floor(Date.now() / 1000), chat: { id: CHAT, type: "private" }, from, ...extra } });
async function sent(r: APIRequestContext) {
  return ((await (await r.get(`${TG}/test/sent`)).json()).result as { method: string; message_id?: number; text?: string; chat?: { id: number }; reply_markup?: { inline_keyboard: { text: string; callback_data?: string }[][] } }[]);
}

test("telegram bot: link account, text and voice intake with AI, accept button, test notification", async ({ page, request }) => {
  test.setTimeout(180_000);
  await request.post(`${TG}/test/reset`);
  await login(page);

  // Self-contained: a client to match and a Claude key (fake endpoint).
  await page.goto("/clients?q=Сырный");
  if (!(await page.getByRole("link", { name: "Сырный Двор", exact: true }).count())) {
    await page.getByRole("button", { name: "Контрагент", exact: true }).click();
    await page.getByRole("dialog").getByLabel("Название", { exact: true }).fill("Сырный Двор");
    await page.getByRole("dialog").getByRole("button", { name: "Создать" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Сырный Двор" })).toBeVisible();
  }
  await page.goto("/settings/integrations");
  await page.getByLabel("API-ключ").fill("sk-ant-test-key-0123456789abcdefghij");
  await page.locator("form").filter({ has: page.getByLabel("API-ключ") }).getByRole("button", { name: "Сохранить и проверить" }).click();
  await expect(page.getByText(/Ключ работает/)).toBeVisible({ timeout: 15_000 });

  await page.goto("/settings/integrations");
  await page.getByLabel("Токен бота").fill(TOKEN);
  await page.locator("form").filter({ has: page.getByLabel("Токен бота") }).getByRole("button", { name: "Сохранить и проверить" }).click();
  await expect(page.getByText("Бот @ryurik_test_bot на связи.")).toBeVisible({ timeout: 15_000 });

  // Link from the profile.
  await page.goto("/settings");
  await page.getByLabel("Ваш пароль для подключения").fill("not-the-password-1");
  await page.getByRole("button", { name: "Подключить Telegram" }).click();
  await expect(page.getByText("Неверный пароль")).toBeVisible();
  await page.getByLabel("Ваш пароль для подключения").fill(ADMIN.password);
  await page.getByRole("button", { name: "Подключить Telegram" }).click();
  const href = await page.getByRole("link", { name: /Открыть @ryurik_test_bot/ }).getAttribute("href");
  const code = new URL(href!).searchParams.get("start")!;
  await expect(async () => {
    await push(request, message({ text: `/start ${code}`, entities: [{ type: "bot_command", offset: 0, length: 6 }] }));
    await expect.poll(async () => (await sent(request)).some((m) => m.text?.startsWith("Готово")), { timeout: 4000 }).toBe(true);
  }).toPass({ timeout: 60_000 });
  await page.reload();
  await expect(page.getByText("Подключён как @admin_tg")).toBeVisible();

  // Text about a client → AI suggestion → accept via button.
  await push(request, message({ text: "Сырный Двор просит встречу, нужно КП" }));
  await expect.poll(async () => (await sent(request)).find((m) => m.method === "editMessageText" && m.text?.includes("Сырный Двор")), { timeout: 40_000 }).toBeTruthy();
  const report = (await sent(request)).filter((m) => m.method === "editMessageText").at(-1)!;
  const acc = report.reply_markup!.inline_keyboard[0].find((b) => b.text.includes("Принять"))!.callback_data!;
  await push(request, { callback_query: { id: "cb1", from, chat_instance: "x", data: acc, message: { message_id: report.message_id ?? 0, chat: { id: CHAT, type: "private" }, date: 0 } } });
  await expect.poll(async () => (await sent(request)).some((m) => m.text?.startsWith("✅ Принято")), { timeout: 20_000 }).toBe(true);

  // Voice: transcribed locally, stored as a document, lands in inbox.
  await push(request, message({ voice: { file_id: "voice-1", file_unique_id: "v1", duration: 3, mime_type: "audio/ogg" } }));
  await expect.poll(async () => (await sent(request)).filter((m) => m.text?.startsWith("Принял")).length, { timeout: 90_000 }).toBeGreaterThanOrEqual(2);
  await page.goto("/inbox?view=new");
  await page.goto("/inbox?view=done");
  await page.goto("/inbox");
  await expect(page.locator('[data-testid^="inbox-🎙"]').first()).toBeVisible({ timeout: 10_000 });

  // /today and a test notification.
  await push(request, message({ text: "/today", entities: [{ type: "bot_command", offset: 0, length: 6 }] }));
  await expect.poll(async () => (await sent(request)).some((m) => /Задачи|События|ничего не запланировано/.test(m.text ?? "")), { timeout: 15_000 }).toBe(true);
  await page.goto("/settings");
  await page.getByRole("button", { name: "Тест", exact: true }).click();
  await expect.poll(async () => (await sent(request)).some((m) => m.text?.includes("Тестовое уведомление")), { timeout: 15_000 }).toBe(true);
});
