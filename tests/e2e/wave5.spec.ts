import nodemailer from "nodemailer";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { ADMIN, login } from "./helpers";

const MAILBOX = "sales@ryurik.test";
const AI_KEY = "sk-ant-test-key-0123456789abcdefghij";
const TG = "http://127.0.0.1:3198";
const TOKEN = "123456789:AAH-test-token-abcdefghijklmnopqrstu";
const AI = "http://127.0.0.1:3199";

async function newClient(page: Page, name: string, fill?: (d: ReturnType<Page["getByRole"]>) => Promise<void>) {
  await page.goto("/clients");
  await page.getByRole("button", { name: "Контрагент", exact: true }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Название", { exact: true }).fill(name);
  await fill?.(d);
  await d.getByRole("button", { name: "Создать" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return page.url();
}

async function companyDetails(page: Page) {
  await page.goto("/settings/integrations");
  await page.getByLabel("Ключ DaData").fill("0123456789abcdef0123456789abcdef01234567");
  await page.locator("form").filter({ has: page.getByLabel("Ключ DaData") }).getByRole("button", { name: "Сохранить и проверить" }).click();
  await expect(page.getByText("Ключ работает: найдено «ПАО Сбербанк»")).toBeVisible({ timeout: 15_000 });
  await page.goto("/settings/company");
  await page.getByLabel("ИНН", { exact: true }).fill("7707083893");
  await page.getByRole("button", { name: "Заполнить по ИНН" }).click();
  await expect(page.getByLabel("Краткое название")).toHaveValue("ПАО Сбербанк");
  await page.getByLabel("БИК").fill("044525225");
  await page.getByRole("button", { name: "Найти банк по БИК" }).click();
  await expect(page.getByLabel("Корр. счёт")).toHaveValue("30101810400000000225");
  await page.getByLabel("Расчётный счёт").fill("40702810900000000001");
  await page.getByRole("button", { name: "Сохранить реквизиты" }).click();
  await expect(page.getByText("Реквизиты сохранены")).toBeVisible();
}

async function saveAiKey(page: Page) {
  await page.goto("/settings/integrations");
  await page.getByLabel("API-ключ").fill(AI_KEY);
  await page.locator("form").filter({ has: page.getByLabel("API-ключ") }).getByRole("button", { name: "Сохранить и проверить" }).click();
  await expect(page.getByText(/Ключ работает, модель/)).toBeVisible({ timeout: 15_000 });
}

async function ensureMailbox(page: Page) {
  await page.goto("/settings/mail");
  if (await page.getByTestId(`mail-${MAILBOX}`).isVisible().catch(() => false)) return;
  await page.getByRole("button", { name: "Подключить ящик" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Почтовый сервис" }).click();
  await page.getByRole("option", { name: "Другой сервер" }).click();
  await dialog.getByLabel("Email", { exact: true }).fill(MAILBOX);
  await dialog.getByLabel("Пароль приложения").fill("secret");
  await dialog.getByLabel("IMAP (входящие): сервер").fill("127.0.0.1");
  await dialog.getByLabel("IMAP (входящие): порт").fill("3143");
  await dialog.getByLabel("SMTP (отправка): сервер").fill("127.0.0.1");
  await dialog.getByLabel("SMTP (отправка): порт").fill("3025");
  for (const box of await dialog.getByRole("checkbox", { name: "SSL/TLS" }).all()) await box.click();
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByTestId(`mail-${MAILBOX}`)).toContainText("Работает", { timeout: 20_000 });
}

test("consulting: CRM settings, custom field, booking, results, invoice, package and loss reason", async ({ page }) => {
  test.setTimeout(240_000);
  await login(page);
  await companyDetails(page);

  await page.goto("/settings/crm");
  await page.getByRole("button", { name: "Тип консультации" }).click();
  let d = page.getByRole("dialog");
  await d.getByLabel("Название").fill("Первичная консультация");
  await d.getByLabel("Цена, ₽").fill("5000");
  await d.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByTestId("consultation-type")).toContainText("Первичная консультация");
  await page.getByRole("button", { name: "Поле", exact: true }).click();
  d = page.getByRole("dialog");
  await d.getByLabel("Название поля").fill("Ниша");
  await d.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByTestId("custom-field")).toContainText("Ниша");
  await page.getByLabel("Новая причина отказа").fill("Дорого");
  await page.getByRole("button", { name: "Добавить", exact: true }).click();
  await expect(page.getByRole("button", { name: "Убрать «Дорого»" })).toBeVisible();

  const clientUrl = await newClient(page, "ИП Консультов", async (dialog) => { await dialog.getByLabel("Ниша").fill("Розница"); });
  await expect(page.getByTestId("custom-values")).toContainText("Розница");

  // Book, write down the result, invoice it.
  const panel = page.getByTestId("client-consulting");
  await panel.getByRole("button", { name: "Записать" }).click();
  d = page.getByRole("dialog");
  await expect(d.getByLabel("Стоимость, ₽")).toHaveValue("5000.00");
  await d.getByLabel("Тема").fill("Разбор продаж");
  await d.getByRole("button", { name: "Записать" }).click();
  await expect(panel.getByRole("link", { name: /Разбор продаж/ })).toBeVisible();
  await page.goto("/consultations");
  await page.getByRole("link", { name: /Разбор продаж/ }).first().click();
  await page.getByLabel("Что обсудили и решили").fill("Согласовали план");
  await page.getByLabel("Следующий шаг").fill("Прислать план работ");
  await page.getByRole("button", { name: "Сохранить итоги" }).click();
  await expect(page.getByText(/Итоги сохранены · задача по следующему шагу создана/)).toBeVisible();
  await page.goto("/tasks?view=all");
  await expect(page.getByText("Прислать план работ").first()).toBeVisible();
  await page.goto(clientUrl);
  await panel.getByRole("button", { name: /Счёт за 1/ }).click();
  await expect(page).toHaveURL(/\/billing\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await expect(page.getByText(/5\s000/).first()).toBeVisible();

  // A package of two hours: a held hour is written off, nothing new to invoice.
  await page.goto(clientUrl);
  await panel.getByRole("button", { name: "Абонемент" }).click();
  d = page.getByRole("dialog");
  await d.getByLabel("Часов").fill("2");
  await d.getByLabel("Стоимость, ₽").fill("9000");
  await d.getByRole("switch", { name: "Сразу выставить счёт" }).click();
  await d.getByRole("button", { name: "Добавить" }).click();
  await expect(panel.getByTestId("package")).toContainText("Осталось 2 ч");
  await panel.getByRole("button", { name: "Записать" }).click();
  d = page.getByRole("dialog");
  await d.getByLabel("Тема").fill("Вторая встреча");
  await d.getByRole("button", { name: "Записать" }).click();
  await panel.getByRole("link", { name: /Вторая встреча/ }).click();
  await page.getByRole("button", { name: "Сохранить итоги" }).click();
  await expect(page.getByText(/Списана из абонемента/)).toBeVisible();
  await page.goto(clientUrl);
  await expect(panel.getByTestId("package")).toContainText("Осталось 1 ч");
  await expect(panel.getByRole("button", { name: /Счёт за/ })).toHaveCount(0);

  // The package has one hour left; a two-hour session takes it and leaves an hour to invoice.
  await panel.getByRole("button", { name: "Записать" }).click();
  d = page.getByRole("dialog");
  await d.getByLabel("Тема").fill("Длинная сессия");
  await d.getByLabel("Длительность, мин").fill("120");
  await d.getByRole("button", { name: "Записать" }).click();
  await panel.getByRole("link", { name: /Длинная сессия/ }).click();
  await page.getByRole("button", { name: "Сохранить итоги" }).click();
  await expect(page.getByText(/сверх него 1 ч \(2\s500 ₽\)/)).toBeVisible();
  // Made free again, the hour returns to the package and it is active once more.
  await page.getByRole("switch", { name: "Оплачивается" }).click();
  await page.getByRole("button", { name: "Сохранить итоги" }).click();
  await expect(page.getByText("Бесплатная")).toBeVisible();
  await page.goto(clientUrl);
  await expect(panel.getByTestId("package")).toContainText("Осталось 1 ч");
  await expect(panel.getByTestId("package")).toContainText("Действует");

  // A lost deal asks why.
  await page.getByRole("button", { name: "Сделка", exact: true }).click();
  d = page.getByRole("dialog");
  await d.getByLabel("Название", { exact: true }).fill("Сопровождение");
  await d.getByRole("combobox", { name: "Этап" }).click();
  await page.getByRole("option", { name: "Проиграна" }).click();
  await d.getByRole("button", { name: "Создать" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("tab", { name: /Сделки/ }).click();
  await page.getByRole("link", { name: /Сопровождение/ }).first().click();
  await page.getByTestId("loss-reason").getByRole("button", { name: "Дорого" }).click();
  await expect(page.getByTestId("loss-reason")).toContainText("Причина отказа: Дорого");
  await page.goto("/reports");
  await expect(page.getByText("Почему отказываются")).toBeVisible();
  await expect(page.getByText("Дорого").first()).toBeVisible();
});

test("knowledge base, mail labels, rules, signature, reply draft and snooze", async ({ page }) => {
  test.setTimeout(300_000);
  await login(page);
  await saveAiKey(page);
  await ensureMailbox(page);

  await page.goto("/knowledge");
  await page.getByRole("button", { name: "Статья" }).click();
  let d = page.getByRole("dialog");
  await d.getByLabel("Название").fill("Подготовка к консультации");
  await d.getByLabel("Раздел").fill("Ответы клиентам");
  await d.getByLabel("Текст").fill("Пришлите отчёт о продажах за квартал до консультации.");
  await d.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Подготовка к консультации" })).toBeVisible();
  await page.goto("/knowledge?q=продажи");
  await expect(page.getByTestId("article")).toContainText("Подготовка к консультации");

  await page.goto("/settings/mail-rules");
  await page.getByRole("button", { name: "Метка", exact: true }).click();
  d = page.getByRole("dialog");
  await d.getByLabel("Название").fill("Заявка");
  await d.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByTestId("mail-label")).toContainText("Заявка");
  await page.getByRole("button", { name: "Правило" }).click();
  d = page.getByRole("dialog");
  await d.getByLabel("Название правила").fill("Заявки на консультацию");
  await d.getByLabel("Тема содержит").fill("консультац");
  await d.getByLabel("Поставить метку").selectOption({ label: "Заявка" });
  await d.getByLabel("Назначить ответственного").selectOption({ label: "Админ Тестов" });
  await d.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByTestId("mail-rule")).toContainText("метка «Заявка»");

  await page.goto("/settings");
  await page.getByLabel("Моя подпись").fill("С уважением, консультант Админ");
  await page.getByRole("button", { name: "Сохранить подпись" }).click();
  await expect(page.getByText("Подпись сохранена")).toBeVisible();

  const t = nodemailer.createTransport({ host: "127.0.0.1", port: 3025, secure: false, ignoreTLS: true });
  await t.sendMail({ from: "Пётр <petr@rules-test.ru>", to: MAILBOX, subject: "Нужна консультация по продажам", text: "Как подготовиться?" });
  const row = page.getByTestId("thread-Нужна консультация по продажам");
  await expect(async () => {
    await page.goto("/mail");
    await page.getByRole("button", { name: "Проверить почту" }).click();
    await page.waitForTimeout(3000);
    await page.reload();
    await expect(row).toContainText("Заявка", { timeout: 2000 });
  }).toPass({ timeout: 120_000 });
  await expect(row).toContainText("Админ Тестов");
  await page.getByRole("button", { name: "Заявка", exact: true }).click();
  await expect(page).toHaveURL(/label=/);
  await row.click();
  await expect(page.getByTestId("thread-label")).toHaveText("Заявка");

  // Claude drafts a reply, using the knowledge base.
  await page.getByRole("button", { name: "Ответить" }).last().click();
  const text = page.getByLabel("Текст");
  await page.getByRole("button", { name: "Черновик от Claude" }).click();
  await expect(text).toHaveValue(/Черновик ответа.*По статье: Подготовка к консультации/, { timeout: 30_000 });
  await page.getByRole("button", { name: "База знаний" }).click();
  await page.getByRole("button", { name: "Подготовка к консультации" }).click();
  await expect(text).toHaveValue(/Пришлите отчёт о продажах/);
  await page.getByRole("button", { name: "Отправить" }).click();
  await expect(page.getByText("С уважением, консультант Админ").first()).toBeAttached({ timeout: 30_000 });

  // Snooze hides it until later; it can be brought back.
  await page.getByRole("button", { name: "Отложить" }).click();
  await page.getByRole("menuitem", { name: "Через неделю" }).click();
  await expect(page).toHaveURL(/\/mail$/);
  await expect(row).toBeHidden();
  await page.goto("/mail?box=snoozed");
  await row.click();
  await page.getByRole("button", { name: "Вернуть сейчас" }).click();
  await expect(page.getByRole("button", { name: "Отложить" })).toBeVisible();
  await page.goto("/mail");
  await expect(row).toBeVisible();
});

const CHAT = 555001;
const from = { id: CHAT, is_bot: false, first_name: "Админ", username: "admin_tg" };
let msgId = Math.floor(Date.now() / 1000) % 1_000_000;
type Sent = { method: string; message_id?: number; text?: string; reply_markup?: { inline_keyboard: { text: string; callback_data?: string }[][] } };
const push = (r: APIRequestContext, update: object) => r.post(`${TG}/test/update`, { data: update });
const message = (extra: object) => ({ message: { message_id: msgId++, date: Math.floor(Date.now() / 1000), chat: { id: CHAT, type: "private" }, from, ...extra } });
const sent = async (r: APIRequestContext) => (await (await r.get(`${TG}/test/sent`)).json()).result as Sent[];

test("voice control: a spoken command is confirmed by a button and creates a task and a consultation", async ({ page, request }) => {
  test.setTimeout(240_000);
  await request.post(`${TG}/test/reset`);
  await login(page);
  await saveAiKey(page);
  await newClient(page, "ООО Голосовой");

  await page.goto("/settings/integrations");
  await page.getByLabel("Токен бота").fill(TOKEN);
  await page.locator("form").filter({ has: page.getByLabel("Токен бота") }).getByRole("button", { name: "Сохранить и проверить" }).click();
  await expect(page.getByText("Бот @ryurik_test_bot на связи.")).toBeVisible({ timeout: 15_000 });
  await page.goto("/settings");
  // Earlier specs may have linked the admin to another chat: start afresh.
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
  await expect(async () => {
    await push(request, message({ text: `/start ${code}`, entities: [{ type: "bot_command", offset: 0, length: 6 }] }));
    await expect.poll(async () => (await sent(request)).some((m) => m.text?.startsWith("Готово")), { timeout: 4000 }).toBe(true);
  }).toPass({ timeout: 60_000 });

  const say = async (reply: object, head: string) => {
    await request.post(`${TG}/test/reset`);
    await request.post(`${AI}/test/voice`, { data: reply });
    await push(request, message({ voice: { file_id: "voice-1", file_unique_id: `v${msgId}`, duration: 3, mime_type: "audio/ogg" } }));
    // On failure the message shows everything the bot said instead.
    await expect.poll(async () => (await sent(request)).map((m) => `${m.method}: ${m.text}`).join("\n"), { timeout: 90_000 }).toContain(head);
    const ask = (await sent(request)).find((m) => m.text?.includes(head))!;
    const ok = ask.reply_markup!.inline_keyboard[0][0].callback_data!;
    await push(request, { callback_query: { id: `cb${msgId}`, from, chat_instance: "x", data: ok, message: { message_id: ask.message_id ?? 0, chat: { id: CHAT, type: "private" }, date: 0 } } });
  };
  const tomorrow = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date(Date.now() + 86_400_000));

  await say({ intent: "task", client: "ООО Голосовой", title: "Позвонить по договору", date: tomorrow, time: "15:00", durationMin: null }, "Поставить задачу");
  await expect.poll(async () => (await sent(request)).some((m) => m.text?.startsWith("✅ Задача")), { timeout: 20_000 }).toBe(true);
  await page.goto("/tasks?view=all");
  await expect(page.getByText("Позвонить по договору").first()).toBeVisible();

  await say({ intent: "consultation", client: "ООО Голосовой", title: "Голосовая запись", date: tomorrow, time: "11:00", durationMin: 30 }, "Записать консультацию");
  await expect.poll(async () => (await sent(request)).some((m) => m.text?.startsWith("🗓 Записал")), { timeout: 20_000 }).toBe(true);
  await page.goto("/consultations");
  await expect(page.getByRole("link", { name: /Голосовая запись/ }).first()).toBeVisible();
  // Nothing is planned for today, so «провёл консультацию» records a new held session.
  await say({ intent: "consultation_done", client: "ООО Голосовой", title: "Обсудили сроки", date: null, time: null, durationMin: 45 }, "Записать проведённую консультацию");
  await expect.poll(async () => (await sent(request)).some((m) => m.text?.startsWith("✅ Консультация отмечена")), { timeout: 20_000 }).toBe(true);
  // Said again, the bot warns that it is already recorded.
  await request.post(`${TG}/test/reset`);
  await push(request, message({ voice: { file_id: "voice-1", file_unique_id: `v${msgId}`, duration: 3, mime_type: "audio/ogg" } }));
  await expect.poll(async () => (await sent(request)).map((m) => m.text).join("\n"), { timeout: 90_000 }).toContain("Уже отмечена");
  await request.post(`${AI}/test/voice`);
});
