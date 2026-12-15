import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { ADMIN, login } from "./helpers";

const TG = "http://127.0.0.1:3198";
const TOKEN = "123456789:AAH-test-token-abcdefghijklmnopqrstu";
const CHAT = 555002;
const from = { id: CHAT, is_bot: false, first_name: "Админ", username: "admin_tg4" };
let msgId = 5000;

type Sent = { method: string; message_id?: number; text?: string; chat?: { id: number }; reply_markup?: { inline_keyboard: { text: string; callback_data?: string }[][] } };
const push = (r: APIRequestContext, update: object) => r.post(`${TG}/test/update`, { data: update });
const message = (text: string) => ({
  message: { message_id: msgId++, date: Math.floor(Date.now() / 1000), chat: { id: CHAT, type: "private" }, from, text,
    ...(text.startsWith("/") ? { entities: [{ type: "bot_command", offset: 0, length: text.split(" ")[0].length }] } : {}) },
});
const callback = (data: string, messageId: number) => ({ callback_query: { id: `cb${msgId++}`, from, chat_instance: "x", data, message: { message_id: messageId, chat: { id: CHAT, type: "private" }, date: 0 } } });
const sent = async (r: APIRequestContext) => (((await (await r.get(`${TG}/test/sent`)).json()).result) as Sent[]).filter((m) => m.chat?.id === CHAT);
const lastMatching = async (r: APIRequestContext, re: RegExp) => (await sent(r)).filter((m) => re.test(m.text ?? "")).at(-1);
const button = (m: Sent, label: RegExp) => m.reply_markup!.inline_keyboard.flat().find((b) => label.test(b.text))!.callback_data!;

async function newClient(page: Page, name: string, phone?: string) {
  await page.goto("/clients");
  await page.getByRole("button", { name: "Клиент", exact: true }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Название", { exact: true }).fill(name);
  if (phone) await d.getByLabel("Телефон").fill(phone);
  await d.getByRole("button", { name: "Создать" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return page.url();
}

async function linkTelegram(page: Page, request: APIRequestContext) {
  await page.goto("/settings/integrations");
  await page.getByLabel("Токен бота").fill(TOKEN);
  await page.locator("form").filter({ has: page.getByLabel("Токен бота") }).getByRole("button", { name: "Сохранить и проверить" }).click();
  await expect(page.getByText("Бот @ryurik_test_bot на связи.")).toBeVisible({ timeout: 15_000 });
  await page.goto("/settings");
  // Another spec may have linked the admin already: unlink from the Telegram card first.
  const disconnect = page.locator('[data-slot="card"]').filter({ hasText: "Уведомления и приём информации о клиентах через бота" }).getByRole("button", { name: "Отключить", exact: true });
  if (await disconnect.isVisible()) {
    page.once("dialog", (d) => void d.accept());
    await disconnect.click();
  }
  await page.getByLabel("Ваш пароль для подключения").fill(ADMIN.password);
  await page.getByRole("button", { name: "Подключить Telegram" }).click();
  const href = await page.getByRole("link", { name: /Открыть @ryurik_test_bot/ }).getAttribute("href");
  const code = new URL(href!).searchParams.get("start")!;
  await expect(async () => {
    await push(request, message(`/start ${code}`));
    await expect.poll(async () => (await sent(request)).some((m) => m.text?.startsWith("Готово")), { timeout: 4000 }).toBe(true);
  }).toPass({ timeout: 60_000 });
}

test("telegram: task from a phrase, buttons, client card with note, debts and week", async ({ page, request }) => {
  test.setTimeout(180_000);
  await request.post(`${TG}/test/reset`);
  await login(page);
  const clientUrl = await newClient(page, "ООО Василёк", "+7 (903) 111-22-33");
  await linkTelegram(page, request);

  await push(request, message("/task позвонить Васильку завтра в 15:00"));
  await expect.poll(async () => (await lastMatching(request, /Задача:/))?.text, { timeout: 20_000 }).toContain("Позвонить Васильку");
  const created = (await lastMatching(request, /Задача:/))!;
  expect(created.text).toContain("в 15:00");
  expect(created.text).toContain("ООО Василёк");
  await push(request, callback(button(created, /Выполнено/), created.message_id!));
  await expect.poll(async () => (await sent(request)).some((m) => m.method === "editMessageText" && m.text?.startsWith("✅ Выполнено")), { timeout: 20_000 }).toBe(true);
  await page.goto("/tasks?view=done");
  await expect(page.getByText("Позвонить Васильку")).toBeVisible();

  await push(request, message("/client Василёк"));
  await expect.poll(async () => (await lastMatching(request, /<b>ООО Василёк<\/b>/))?.text, { timeout: 20_000 }).toContain("+7 (903) 111-22-33");
  const card = (await lastMatching(request, /<b>ООО Василёк<\/b>/))!;
  await push(request, callback(button(card, /Заметка/), card.message_id!));
  await expect.poll(async () => !!(await lastMatching(request, /Напишите заметку/)), { timeout: 20_000 }).toBe(true);
  const prompt = (await lastMatching(request, /Напишите заметку/))!;
  const reply = message("Просят перенести доставку на среду");
  await push(request, { message: { ...reply.message, reply_to_message: { message_id: prompt.message_id, date: 0, chat: { id: CHAT, type: "private" }, text: prompt.text } } });
  await expect.poll(async () => !!(await lastMatching(request, /Заметка добавлена/)), { timeout: 20_000 }).toBe(true);
  await page.goto(clientUrl);
  await expect(page.getByText("Просят перенести доставку на среду").first()).toBeVisible();

  // Private memory writes require one confirmation, even when Telegram retries the button.
  const fact = "Документы согласует Анна по вторникам в 11:00";
  await push(request, message(`/remember Василёк | ${fact}`));
  await expect.poll(async () => !!(await lastMatching(request, /Подтвердите в течение/)), { timeout: 20_000 }).toBe(true);
  const draft = (await lastMatching(request, /Подтвердите в течение/))!;
  const yes = button(draft, /Сохранить в память/);
  await push(request, callback(yes, draft.message_id!));
  await push(request, callback(yes, draft.message_id!));
  await expect.poll(async () => !!(await lastMatching(request, /Запись сохранена/)), { timeout: 20_000 }).toBe(true);
  await push(request, message("/memory Василёк"));
  await expect.poll(async () => (await lastMatching(request, /^Память ·/))?.text, { timeout: 20_000 }).toContain(fact);
  await page.goto(clientUrl.replace("/clients/", "/m/clients/"));
  await expect(page.getByRole("region", { name: "Заметки" }).getByText(fact, { exact: true })).toHaveCount(1);

  await push(request, message("/debts"));
  await expect.poll(async () => !!(await lastMatching(request, /Неоплаченных выставленных счетов нет|Нам должны/)), { timeout: 20_000 }).toBe(true);
  await push(request, message("/week"));
  await expect.poll(async () => !!(await lastMatching(request, /На неделю ничего|<b>/)), { timeout: 20_000 }).toBe(true);
});

test("bell: an assigned task shows up for the colleague; quick task from Ctrl+K; duplicate warning", async ({ browser }) => {
  test.setTimeout(150_000);
  const admin = await (await browser.newContext()).newPage();
  await login(admin);
  const email = `bell-${Date.now()}@ryurik.local`;
  await admin.goto("/settings/users");
  await admin.getByRole("button", { name: "Добавить" }).click();
  await admin.getByLabel("Имя").fill("Коллега Колокольчик");
  await admin.getByLabel("Email").fill(email);
  await admin.getByRole("button", { name: "Создать" }).click();
  const password = (await admin.getByTestId("secret-password").textContent())!.trim();
  await admin.getByRole("button", { name: "Готово" }).click();

  await admin.goto("/tasks?new=1");
  const d = admin.getByRole("dialog");
  await d.getByLabel("Что сделать").fill("Проверить остатки на складе");
  // A task for a colleague is delegated, and a delegated task has a deadline.
  await d.getByLabel("Срок").fill(new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date(Date.now() + 86_400_000)));
  await d.getByRole("combobox", { name: "Исполнитель" }).click();
  await admin.getByRole("option", { name: "Коллега Колокольчик" }).click();
  await d.getByRole("button", { name: "Создать" }).click();
  await expect(admin.getByText("Задача создана")).toBeVisible();

  const col = await (await browser.newContext()).newPage();
  await login(col, email, password);
  await col.getByRole("button", { name: /Уведомления: \d+ новых/ }).click();
  const item = col.getByTestId("notification").filter({ hasText: "поручил(а) вам задачу" });
  await expect(item).toContainText("Проверить остатки на складе");
  await item.click();
  await expect(col).toHaveURL(/\/tasks/);
  await expect(col.getByRole("button", { name: "Уведомления", exact: true })).toBeVisible();

  await admin.keyboard.press("Control+k");
  await admin.getByPlaceholder("Клиент, сделка, раздел, действие…").fill("сверить акты завтра в 11:00");
  await admin.getByRole("option", { name: /Создать задачу/ }).click();
  await expect(admin.getByText(/Задача создана на \d{2}\.\d{2}\.\d{4} в 11:00/)).toBeVisible();

  await newClient(admin, "Дубликатов и Партнёры", "+7 905 000-11-22");
  await admin.goto("/clients");
  await admin.getByRole("button", { name: "Клиент", exact: true }).click();
  const form = admin.getByRole("dialog");
  await form.getByLabel("Телефон").fill("8 905 000 11 22");
  await form.getByLabel("Название", { exact: true }).fill("Совсем другое имя");
  await expect(form.getByTestId("duplicate-hint")).toContainText("Дубликатов и Партнёры — тот же телефон");

  await admin.goto("/reports");
  await expect(admin.getByText("Поступления денег")).toBeVisible();
  await admin.goto("/dashboard");
  await expect(admin.getByRole("heading", { name: "Сводка" })).toBeAttached();
});
