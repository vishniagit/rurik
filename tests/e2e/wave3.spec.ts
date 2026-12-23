import { readFileSync } from "node:fs";
import nodemailer from "nodemailer";
import { expect, test, type Page } from "@playwright/test";
import { login, logout } from "./helpers";

const MAILBOX = "sales@ryurik.test";
const AI_KEY = "sk-ant-test-key-0123456789abcdefghij";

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

async function newClient(page: Page, name: string) {
  await page.goto("/clients");
  await page.getByRole("button", { name: "Контрагент", exact: true }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Название", { exact: true }).fill(name);
  await d.getByRole("button", { name: "Создать" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return page.url();
}

async function newUser(page: Page, name: string, role: "Менеджер" | "Наблюдатель") {
  const email = `${role === "Менеджер" ? "m" : "o"}-${Date.now()}@ryurik.local`;
  await page.goto("/settings/users");
  await page.getByRole("button", { name: "Добавить" }).click();
  await page.getByLabel("Имя").fill(name);
  await page.getByLabel("Email").fill(email);
  if (role === "Наблюдатель") {
    await page.getByRole("dialog").getByRole("combobox").click();
    await page.getByRole("option", { name: "Наблюдатель" }).click();
  }
  await page.getByRole("button", { name: "Создать" }).click();
  const password = (await page.getByTestId("secret-password").textContent())!.trim();
  await page.getByRole("button", { name: "Готово" }).click();
  return { email, password };
}

test("mail workflow: responsible, close/reopen, follow-up reminder, scheduled send and cancel", async ({ page }) => {
  test.setTimeout(300_000);
  await login(page);
  await ensureMailbox(page);
  const t = nodemailer.createTransport({ host: "127.0.0.1", port: 3025, secure: false, ignoreTLS: true });
  await t.sendMail({ from: "Ольга <olga@workflow-test.ru>", to: MAILBOX, subject: "Вопрос по поставке", text: "Когда отгрузка?" });
  await expect(async () => {
    await page.goto("/mail");
    await page.getByRole("button", { name: "Проверить почту" }).click();
    await page.waitForTimeout(3000);
    await page.reload();
    await expect(page.getByTestId("thread-Вопрос по поставке")).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 120_000 });
  await page.getByTestId("thread-Вопрос по поставке").click();

  await page.getByRole("button", { name: /Ответственный:/ }).click();
  await page.getByRole("menuitemradio", { name: "Админ Тестов" }).click();
  await expect(page.getByText("Ответственный назначен")).toBeVisible();
  await page.goto("/mail?box=mine");
  await expect(page.getByTestId("thread-Вопрос по поставке")).toContainText("Админ Тестов");
  await page.getByTestId("thread-Вопрос по поставке").click();

  await page.getByRole("button", { name: "Напомнить, если не ответят" }).click();
  await page.getByRole("menuitem", { name: "Через 3 дня" }).click();
  await expect(page.getByTestId("followup")).toContainText("Жду ответа до");
  await page.getByRole("button", { name: "Снять напоминание" }).click();
  await expect(page.getByTestId("followup")).toBeHidden();

  await page.getByRole("button", { name: "Закрыть", exact: true }).click();
  await expect(page.getByText("Переписка закрыта")).toBeVisible();
  await page.goto("/mail?box=open");
  await expect(page.getByTestId("thread-Вопрос по поставке")).toBeHidden();

  // A new letter reopens it.
  await t.sendMail({ from: "Ольга <olga@workflow-test.ru>", to: MAILBOX, subject: "Re: Вопрос по поставке", text: "Ещё вопрос", inReplyTo: undefined });
  await expect(async () => {
    await page.goto("/mail?box=open");
    await page.getByRole("button", { name: "Проверить почту" }).click();
    await page.waitForTimeout(3000);
    await page.reload();
    await expect(page.getByTestId(/thread-.*Вопрос по поставке/).first()).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 120_000 });

  // Scheduled send shows up and can be cancelled.
  await page.goto("/mail");
  await page.getByRole("button", { name: "Написать" }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Кому").fill("client@workflow-test.ru");
  await d.getByLabel("Тема").fill("Письмо на завтра");
  await d.getByLabel("Текст").fill("Доброе утро!");
  await d.getByRole("button", { name: "Позже / напомнить" }).click();
  const tomorrow = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date(Date.now() + 86_400_000));
  await d.getByLabel("Отправить позже (по Москве)").fill(`${tomorrow}T09:00`);
  await d.getByLabel("Напомнить, если не ответят").selectOption("3");
  await d.getByRole("button", { name: "Запланировать" }).click();
  await expect(page.getByText(/Письмо уйдёт/)).toBeVisible();
  await page.goto("/mail?box=scheduled");
  const row = page.getByTestId("scheduled-mail").filter({ hasText: "Письмо на завтра" });
  await expect(row).toContainText("Уйдёт");
  await row.getByRole("button", { name: "Отменить" }).click();
  await expect(page.getByText("Отправка отменена")).toBeVisible();
  await expect(page.getByTestId("scheduled-mail").filter({ hasText: "Письмо на завтра" })).toBeHidden();
});

test("contracts: Claude finds the end date of an uploaded contract; contracts page and manual edit", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);
  await page.goto("/settings/integrations");
  await page.getByLabel("API-ключ").fill(AI_KEY);
  await page.locator("form").filter({ has: page.getByLabel("API-ключ") }).getByRole("button", { name: "Сохранить и проверить" }).click();
  await expect(page.getByText(/Ключ работает, модель Claude/)).toBeVisible({ timeout: 15_000 });

  await page.goto("/documents");
  await page.locator('input[type="file"]').first().setInputFiles({ name: "Договор аренды офиса.pdf", mimeType: "application/pdf", buffer: readFileSync("tests/fixtures/dogovor.pdf") });
  const docLink = page.getByRole("link", { name: /Договор аренды офиса/ }).first();
  await expect(docLink).toBeVisible({ timeout: 20_000 });
  await page.goto((await docLink.getAttribute("href"))!);
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId("contract-end")).toContainText("осталось", { timeout: 2000 });
  }).toPass({ timeout: 60_000 });
  await expect(page.getByTestId("contract-card")).toContainText("автоматически, уведомить за 30 дн.");

  await page.goto("/documents/contracts?f=expiring");
  await expect(page.getByRole("link", { name: /Договор аренды офиса/ }).first()).toBeVisible();

  await page.getByRole("link", { name: /Договор аренды офиса/ }).first().click();
  await page.getByTestId("contract-card").getByRole("button", { name: "Изменить" }).click();
  await page.getByLabel("Действует до").fill("2030-12-31");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByText("Условия договора сохранены")).toBeVisible();
  await expect(page.getByTestId("contract-card")).toContainText("Указано вручную");
});

test("roles: observer can look but not change; manager sees only own clients when the rule is on", async ({ browser }) => {
  test.setTimeout(150_000);
  const admin = await (await browser.newContext()).newPage();
  await login(admin);
  const observer = await newUser(admin, "Наблюдающий", "Наблюдатель");
  const manager = await newUser(admin, "Свой Менеджер", "Менеджер");
  const foreignUrl = await newClient(admin, "Чужой Клиент Админа");

  const o = await (await browser.newContext()).newPage();
  await login(o, observer.email, observer.password);
  await o.goto(foreignUrl);
  await expect(o.getByRole("heading", { level: 1, name: "Чужой Клиент Админа" })).toBeVisible();
  // Read-only is clear up front: no note form and no «Задача»/«Сделка» buttons (the server refuses them anyway).
  await expect(o.getByLabel("Новая заметка")).toHaveCount(0);
  await expect(o.getByRole("button", { name: "Сделка", exact: true })).toHaveCount(0);
  // The server-side refusal (requireWriter → «только просмотр») still shows its notice.
  await o.goto("/dashboard?readonly=1");
  await expect(o.getByText("У вас роль «Наблюдатель» — изменения недоступны")).toBeVisible();

  await admin.goto("/settings/security");
  await admin.getByLabel("Менеджер видит только своих клиентов").click();
  await expect(admin.getByText("Менеджеры видят только своих клиентов")).toBeVisible();

  const m = await (await browser.newContext()).newPage();
  await login(m, manager.email, manager.password);
  await newClient(m, "Мой Личный Клиент");
  await m.goto("/clients");
  await expect(m.getByRole("link", { name: "Мой Личный Клиент" })).toBeVisible();
  await expect(m.getByRole("link", { name: "Чужой Клиент Админа" })).toHaveCount(0);
  const res = await m.goto(foreignUrl);
  expect(res?.status()).toBe(404);
  // Not even the tab title gives the name away.
  expect(await m.title()).not.toContain("Чужой Клиент Админа");
  // The «Сводка» feed and the «давно без контакта» list follow the same rule.
  await m.goto("/dashboard");
  await expect(m.getByText("Мой Личный Клиент").first()).toBeVisible();
  await expect(m.getByText("Чужой Клиент Админа")).toHaveCount(0);
  await m.goto("/reports");
  await expect(m.getByText("Чужой Клиент Админа")).toHaveCount(0);

  // Transfer: admin hands the manager's work to himself.
  await admin.goto("/settings/users");
  await admin.getByRole("button", { name: "Действия: Свой Менеджер" }).click();
  await admin.getByRole("menuitem", { name: "Передать дела…" }).click();
  await admin.getByLabel("Кому").selectOption({ label: "Админ Тестов" });
  await admin.getByRole("button", { name: "Передать" }).click();
  await expect(admin.getByText(/Передано Админ Тестов: клиентов 1/)).toBeVisible();
  await m.goto("/clients");
  await expect(m.getByRole("link", { name: "Мой Личный Клиент" })).toHaveCount(0);

  await admin.goto("/settings/security");
  await admin.getByLabel("Менеджер видит только своих клиентов").click();
  await expect(admin.getByText("Менеджеры видят всех клиентов")).toBeVisible();
  await logout(admin);
});

test("client bot: customer writes, is recognised by phone, manager answers from «Чаты»", async ({ page, request }) => {
  test.setTimeout(150_000);
  await login(page);
  await page.goto("/clients");
  await page.getByRole("button", { name: "Контрагент", exact: true }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Название", { exact: true }).fill("Телеграмный Клиент");
  await d.getByLabel("Телефон").fill("+7 (916) 555-44-33");
  await d.getByRole("button", { name: "Создать" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Телеграмный Клиент" })).toBeVisible();

  await page.goto("/settings/integrations");
  await page.getByLabel("Токен (бот для клиентов)").fill("987654321:AAH-client-bot-token-abcdefghijklmn");
  await page.locator("form").filter({ has: page.getByLabel("Токен (бот для клиентов)") }).getByRole("button", { name: "Сохранить и проверить" }).click();
  await expect(page.getByText("Бот @company_test_bot на связи.")).toBeVisible({ timeout: 15_000 });

  const TG = "http://127.0.0.1:3198";
  const from = { id: 55501, is_bot: false, first_name: "Пётр", last_name: "Клиентов", username: "petr_client" };
  const chat = { id: 55501, type: "private" };
  const push = (message: object) => request.post(`${TG}/test/client-update`, { data: { message: { message_id: Math.floor(Math.random() * 1e6), date: Math.floor(Date.now() / 1000), chat, from, ...message } } });
  await expect(async () => {
    await push({ text: "/start", entities: [{ type: "bot_command", offset: 0, length: 6 }] });
    const sent = (await (await request.get(`${TG}/test/sent`)).json()).result as { bot?: string; text?: string }[];
    expect(sent.some((m) => m.bot === "client" && /Здравствуйте/.test(m.text ?? ""))).toBe(true);
  }).toPass({ timeout: 30_000 });
  await push({ contact: { phone_number: "79165554433", first_name: "Пётр", user_id: 55501 } });
  await push({ text: "Добрый день! Где мой заказ?" });

  await expect(async () => {
    await page.goto("/chats");
    await expect(page.getByTestId("chat-Пётр Клиентов").or(page.getByRole("link", { name: /Телеграмный Клиент/ })).first()).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  await page.getByRole("link", { name: /Телеграмный Клиент/ }).first().click();
  await expect(page.getByTestId("chatmsg-in").last()).toContainText("Где мой заказ?");
  await page.getByLabel("Ответ клиенту").fill("Заказ отгружен сегодня, трек пришлём вечером.");
  await page.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(page.getByTestId("chatmsg-out").last()).toContainText("Заказ отгружен сегодня");
  const sent = (await (await request.get(`${TG}/test/sent`)).json()).result as { bot?: string; text?: string; chat: { id: number } }[];
  expect(sent.some((m) => m.bot === "client" && m.chat.id === 55501 && /Заказ отгружен/.test(m.text ?? ""))).toBe(true);

  await page.getByRole("region", { name: "Переписка" }).getByRole("link", { name: "Телеграмный Клиент", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Телеграмный Клиент" })).toBeVisible();
  await expect(page.getByText(/Telegram: Добрый день! Где мой заказ\?/)).toBeVisible();
});

test("calendar sync (CalDAV): Рюрик events go to the external calendar and back, deletions propagate", async ({ page, request }) => {
  test.setTimeout(150_000);
  const DAV = "http://127.0.0.1:5232";
  const auth = { Authorization: `Basic ${Buffer.from("e2e:e2e-pass").toString("base64")}` };
  await request.fetch(`${DAV}/e2e/work/`, { method: "MKCALENDAR", headers: auth });
  const tomorrow = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date(Date.now() + 86_400_000)).replaceAll("-", "");
  const ext = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//EN", "BEGIN:VEVENT", "UID:ext-1@test", `DTSTAMP:${tomorrow}T000000Z`,
    `DTSTART:${tomorrow}T070000Z`, `DTEND:${tomorrow}T080000Z`, "SUMMARY:Внешняя встреча из Яндекса", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
  expect((await request.put(`${DAV}/e2e/work/ext-1.ics`, { headers: { ...auth, "content-type": "text/calendar" }, data: ext })).status()).toBeLessThan(300);

  await login(page);
  await page.goto("/calendar?view=week");
  const today = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone: "Europe/Moscow" }).format(new Date());
  await page.getByRole("button", { name: `Новое событие ${today} в 16:00` }).click();
  await page.getByRole("dialog").getByLabel("Название").fill("Встреча из Рюрика для синка");
  await page.getByRole("dialog").getByRole("button", { name: "Создать" }).click();
  await expect(page.getByTestId("event-Встреча из Рюрика для синка")).toBeVisible();

  await page.goto("/settings");
  await page.getByRole("radio", { name: "Другой (Nextcloud, iCloud…)" }).click();
  await page.getByLabel("Адрес сервера").fill(`${DAV}/`);
  await page.getByLabel("Логин", { exact: true }).fill("e2e");
  await page.getByLabel("Пароль приложения").fill("e2e-pass");
  await page.getByRole("button", { name: "Подключить" }).click();
  await page.getByRole("button", { name: "work" }).click();
  await expect(page.getByText(/Синхронизировано: получено 1, отправлено [1-9]/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("caldav-connected")).toBeVisible();

  // Pushed to the server…
  const listing = await (await request.fetch(`${DAV}/e2e/work/`, { method: "PROPFIND", headers: { ...auth, Depth: "1" } })).text();
  expect(listing).toMatch(/ryurik-[0-9a-f-]{36}\.ics/);
  // …and the external one is in Рюрик.
  await page.goto("/calendar?view=week");
  await page.getByRole("radio", { name: "Список" }).click();
  await expect(page.getByTestId("event-Внешняя встреча из Яндекса")).toBeVisible();

  // Deleted remotely → deleted in Рюрик on the next sync.
  await request.delete(`${DAV}/e2e/work/ext-1.ics`, { headers: auth });
  await page.goto("/settings");
  await page.getByRole("button", { name: "Синхронизировать сейчас" }).click();
  await expect(page.getByText(/Синхронизировано/)).toBeVisible({ timeout: 30_000 });
  await page.goto("/calendar?view=week");
  await page.getByRole("radio", { name: "Список" }).click();
  await expect(page.getByTestId("event-Встреча из Рюрика для синка")).toBeVisible();
  await expect(page.getByTestId("event-Внешняя встреча из Яндекса")).toHaveCount(0);
});
