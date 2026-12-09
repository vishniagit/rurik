import { createHmac } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { ADMIN, login, logout } from "./helpers";

const TG = "http://127.0.0.1:3198";
const TOKEN = "123456789:AAH-test-token-abcdefghijklmnopqrstu";
const CHAT = 555001;
const from = { id: CHAT, is_bot: false, first_name: "Админ", username: "admin_tg" };
let msgId = 900_000;

const push = (r: APIRequestContext, update: object) => r.post(`${TG}/test/update`, { data: update });
const message = (extra: object) => ({ message: { message_id: msgId++, date: Math.floor(Date.now() / 1000), chat: { id: CHAT, type: "private" }, from, ...extra } });
async function sent(r: APIRequestContext) {
  return ((await (await r.get(`${TG}/test/sent`)).json()).result as { method: string; text?: string; chat?: { id: number } }[]);
}

/** Launch data as Telegram signs it for a Mini App (HMAC with the bot token, see core.telegram.org/bots/webapps). */
function initData(userId: number, token = TOKEN) {
  const fields: Record<string, string> = {
    auth_date: String(Math.floor(Date.now() / 1000)), query_id: `AAE${Date.now()}`,
    user: JSON.stringify({ id: userId, first_name: "Админ", username: "admin_tg" }),
  };
  const check = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  return new URLSearchParams({ ...fields, hash: createHmac("sha256", secret).update(check).digest("hex") }).toString();
}
const launchUrl = (data: string) => `/m#tgWebAppData=${encodeURIComponent(data)}&tgWebAppVersion=8.0&tgWebAppPlatform=android&tgWebAppThemeParams=${encodeURIComponent(JSON.stringify({ bg_color: "#ffffff" }))}`;

/** The team bot with its token, and the admin's Telegram linked to CHAT. */
async function botAndLink(page: Page, request: APIRequestContext) {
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

test.describe("leader app, part 2", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("edit and delete a task, remind about a delegated one, move and delete a meeting, a new client, shortcuts", async ({ page, request }) => {
    test.setTimeout(180_000);
    const email = `leader-nudge-${Date.now()}@ryurik.local`;
    await login(page);
    await page.goto("/settings/users");
    await page.getByRole("button", { name: "Добавить" }).click();
    await page.getByLabel("Имя").fill("Вера Напоминаева");
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Создать" }).click();
    await page.getByRole("button", { name: "Готово" }).click();

    const fab = page.getByRole("button", { name: /^Добавить: задачу/ });
    const addSheet = page.getByRole("dialog", { name: "Добавить" });

    // A task, then «Изменить»: new title, tomorrow at 10:30.
    await page.goto("/m/tasks");
    await fab.click();
    await addSheet.getByLabel("Что сделать").fill("Проверить отчёт сегодня");
    await addSheet.getByRole("button", { name: "Создать задачу" }).click();
    await expect(addSheet).toBeHidden();
    await page.getByRole("button", { name: "Проверить отчёт", exact: true }).click();
    let sheet = page.getByRole("dialog", { name: "Проверить отчёт" });
    await sheet.getByRole("button", { name: "Изменить" }).click();
    sheet = page.getByRole("dialog", { name: "Изменить задачу" });
    await sheet.getByLabel("Что сделать").fill("Проверить отчёт квартала");
    const tomorrow = await page.evaluate(() => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date(Date.now() + 86_400_000)));
    await sheet.getByLabel("День").fill(tomorrow);
    await sheet.getByLabel("Время").fill("10:30");
    await sheet.getByRole("button", { name: "Сохранить" }).click();
    await expect(page.getByText("Задача сохранена")).toBeVisible();
    await expect(page.getByRole("region", { name: "Завтра" }).getByTestId("m-task-Проверить отчёт квартала")).toContainText("завтра 10:30");

    // «Удалить» asks once more.
    await page.getByRole("button", { name: "Проверить отчёт квартала", exact: true }).click();
    sheet = page.getByRole("dialog", { name: "Проверить отчёт квартала" });
    await sheet.getByRole("button", { name: "Удалить" }).click();
    await expect(sheet).toContainText("Вернуть её будет нельзя");
    await sheet.getByRole("button", { name: "Удалить" }).click();
    await expect(page.getByText("Задача удалена")).toBeVisible();
    await expect(page.getByTestId("m-task-Проверить отчёт квартала")).toHaveCount(0);

    // Delegated → «Я поручил», by person → «Напомнить» once an hour.
    await fab.click();
    await addSheet.getByLabel("Что сделать").fill("Собрать акты сверки");
    await addSheet.getByLabel("Кому").selectOption({ label: "Вера Напоминаева" });
    await addSheet.getByRole("button", { name: "Создать задачу" }).click();
    await expect(page.getByText("Поручение отправлено")).toBeVisible();
    await page.goto("/m/tasks?seg=delegated");
    const vera = page.getByRole("region", { name: "Вера Напоминаева" });
    await vera.getByRole("button", { name: "Собрать акты сверки", exact: true }).click();
    sheet = page.getByRole("dialog", { name: "Собрать акты сверки" });
    await sheet.getByRole("button", { name: "Напомнить: Вера Напоминаева" }).click();
    await expect(page.getByText(/^Напомнили/)).toBeVisible();
    await vera.getByRole("button", { name: "Собрать акты сверки", exact: true }).click();
    await sheet.getByRole("button", { name: "Напомнить: Вера Напоминаева" }).click();
    await expect(page.getByText("Уже напомнили — повторить можно через час")).toBeVisible();

    // A meeting: its card moves it (same length) and deletes it.
    await page.goto("/m/calendar");
    await fab.click();
    await addSheet.getByRole("button", { name: "Встреча", exact: true }).click();
    await addSheet.getByLabel("Название").fill("Встреча для переноса");
    await addSheet.getByLabel("Начало").fill("11:00");
    await addSheet.getByLabel("Конец").fill("12:00");
    await addSheet.getByRole("button", { name: "Добавить встречу" }).click();
    await expect(addSheet).toBeHidden();
    const ev = page.getByTestId("m-event-Встреча для переноса");
    await ev.getByRole("button", { name: "Встреча для переноса" }).click();
    sheet = page.getByRole("dialog", { name: "Встреча для переноса" });
    await expect(sheet).toContainText("11:00–12:00");
    await sheet.getByRole("button", { name: "Перенести" }).click();
    sheet = page.getByRole("dialog", { name: "Перенести встречу" });
    await sheet.getByLabel("Начало").fill("15:00");
    await sheet.getByRole("button", { name: "Перенести" }).click();
    await expect(page.getByText("Встреча перенесена")).toBeVisible();
    await expect(ev).toContainText("15:00");
    await expect(ev).toContainText("до 16:00");
    await ev.getByRole("button", { name: "Встреча для переноса" }).click();
    sheet = page.getByRole("dialog", { name: "Встреча для переноса" });
    await sheet.getByRole("button", { name: "Удалить" }).click();
    await sheet.getByRole("button", { name: "Удалить" }).click();
    await expect(page.getByText("Событие удалено")).toBeVisible();
    await expect(ev).toHaveCount(0);

    // A new client in two fields — straight to its card.
    await fab.click();
    await addSheet.getByRole("button", { name: "Клиент", exact: true }).click();
    await addSheet.getByLabel("Название").fill("ООО Мобильный Лид");
    await addSheet.getByLabel("Телефон (необязательно)").fill("+7 900 111-22-33");
    await addSheet.getByRole("button", { name: "Добавить клиента" }).click();
    await expect(page).toHaveURL(/\/m\/clients\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1, name: "ООО Мобильный Лид" })).toBeVisible();

    // Shortcuts of the installed app open the right form; the manifest is the leader app's and needs no session.
    await page.goto("/m?add=event");
    await expect(addSheet.getByRole("button", { name: "Встреча", exact: true })).toHaveAttribute("aria-pressed", "true");
    await addSheet.getByRole("button", { name: "Закрыть" }).click();
    await expect(page).toHaveURL(/\/m$/);
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/leader.webmanifest");
    const manifest = await (await request.get("/leader.webmanifest", { headers: { cookie: "" } })).json();
    expect(manifest.start_url).toBe("/m");

    // On a computer it is a site: sections in a rail on the left, the full version one click away.
    await page.setViewportSize({ width: 1280, height: 800 });
    const nav = page.getByRole("navigation", { name: "Разделы" });
    await expect(nav.getByRole("link", { name: "Полная версия Рюрика" })).toBeVisible();
    const box = await nav.boundingBox();
    expect(box?.x).toBe(0);
    expect(box?.width).toBe(240);

    // Settings: addresses with QR codes and what is ready.
    await page.goto("/settings/leader");
    await expect(page.getByTestId("leader-addresses")).toContainText("/m");
    await expect(page.getByTestId("leader-checks")).toContainText("HTTPS-адрес (домен)");
    await expect(page.getByTestId("leader-checks").locator("li[data-ok]").filter({ hasText: "Распознавание голоса" })).toHaveCount(1);
  });

  test("telegram mini app: signs in by its launch data once, talks to Telegram; /app in the bot", async ({ page, request }) => {
    test.setTimeout(150_000);
    await login(page);
    await botAndLink(page, request);

    // /app: over http the bot sends a link for the browser (Mini App buttons need HTTPS).
    await push(request, message({ text: "/app", entities: [{ type: "bot_command", offset: 0, length: 4 }] }));
    await expect.poll(async () => (await sent(request)).some((m) => m.text?.includes("открывается в браузере телефона") && m.text.includes("/m")), { timeout: 15_000 }).toBe(true);

    // Opened from Telegram without a session: the login page signs in by itself and lands on «Сегодня».
    await logout(page);
    await page.addInitScript(() => {
      const w = window as unknown as { __tg: [string, string][]; TelegramWebviewProxy: { postEvent: (t: string, d: string) => void } };
      w.__tg = [];
      w.TelegramWebviewProxy = { postEvent: (t, d) => { w.__tg.push([t, d]); } };
    });
    const data = initData(CHAT);
    await page.goto(launchUrl(data));
    await expect(page).toHaveURL(/\/m$/, { timeout: 20_000 });
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Админ");
    const events = async () => (await page.evaluate(() => (window as unknown as { __tg: [string, string][] }).__tg)).map(([t, d]) => `${t} ${d}`);
    await expect.poll(events).toContain("web_app_ready {}");
    await expect.poll(events).toContain('web_app_setup_back_button {"is_visible":false}');
    // Inner screens get Telegram's «Назад», and it goes back.
    await page.getByRole("navigation", { name: "Разделы" }).getByRole("link", { name: "Клиенты" }).click();
    await page.locator('a[href^="/m/clients/"]').first().click();
    await expect.poll(events).toContain('web_app_setup_back_button {"is_visible":true}');
    await page.evaluate(() => (window as unknown as { Telegram: { WebView: { receiveEvent: (t: string, d: unknown) => void } } }).Telegram.WebView.receiveEvent("back_button_pressed", null));
    await expect(page).toHaveURL(/\/m\/clients$/);

    // The same launch data again: refused (each works once) — the password form stays.
    await logout(page);
    await page.goto(launchUrl(data));
    await expect(page.getByText("Telegram не подтвердил вход")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByLabel("Пароль")).toBeVisible();
    // Signed by another bot: refused too.
    await page.goto(launchUrl(initData(CHAT, "987654321:AAother-bot-token-abcdefghijklmn")));
    await expect(page.getByText("Telegram не подтвердил вход")).toBeVisible({ timeout: 20_000 });
    // A Telegram account nobody linked: refused.
    await page.goto(launchUrl(initData(777_000_111)));
    await expect(page.getByText("Telegram не подтвердил вход")).toBeVisible({ timeout: 20_000 });
  });
});
