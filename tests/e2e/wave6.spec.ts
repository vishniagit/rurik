import { createHmac } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { login, logout } from "./helpers";

const TG = "http://127.0.0.1:3198";
const TOKEN = "123456789:AAH-test-token-abcdefghijklmnopqrstu";
const MARIA = 777001;
const STRANGER = 777002;
let msgId = Math.floor(Date.now() / 1000) % 1_000_000;

type Sent = { method: string; message_id?: number; text?: string; chat?: { id: number }; reply_markup?: { inline_keyboard: { text: string; callback_data?: string }[][] } };
const from = (chat: number) => ({ id: chat, is_bot: false, first_name: "Мария", username: `maria_${chat}` });
const push = (r: APIRequestContext, update: object) => r.post(`${TG}/test/update`, { data: update });
const sent = async (r: APIRequestContext, chat: number) => ((await (await r.get(`${TG}/test/sent`)).json()).result as Sent[]).filter((m) => m.chat?.id === chat);
const start = (r: APIRequestContext, chat: number, arg: string) =>
  push(r, { message: { message_id: msgId++, date: Math.floor(Date.now() / 1000), chat: { id: chat, type: "private" }, from: from(chat), text: `/start ${arg}`, entities: [{ type: "bot_command", offset: 0, length: 6 }] } });
const press = (r: APIRequestContext, chat: number, data: string, messageId = 0) =>
  push(r, { callback_query: { id: `cb${msgId++}`, from: from(chat), chat_instance: "x", data, message: { message_id: messageId, chat: { id: chat, type: "private" }, date: 0 } } });
const said = (r: APIRequestContext, chat: number) => expect.poll(async () => (await sent(r, chat)).map((m) => m.text).join("\n"), { timeout: 30_000 });

function totp(secret: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secret.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const h = createHmac("sha1", key).update(counter).digest();
  return String((h.readUInt32BE(h[h.length - 1] & 0xf) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** Opens the Telegram step on the login page and returns what it shows. */
async function askToSignIn(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Войти через Telegram" }).click();
  const code = (await page.getByTestId("tg-code").textContent())!.trim();
  const arg = new URL((await page.getByTestId("tg-link").getAttribute("href"))!).searchParams.get("start")!;
  return { code, arg, id: arg.slice("login_".length) };
}

/** The bot offers numbers in that chat; returns the button data for the wanted one. */
async function offered(r: APIRequestContext, chat: number, id: string) {
  let found: Sent | undefined;
  await expect.poll(async () => (found = (await sent(r, chat)).find((m) => m.reply_markup?.inline_keyboard[0][0].callback_data?.startsWith(`lg:${id}:`))), { timeout: 30_000 }).toBeTruthy();
  return { buttons: found!.reply_markup!.inline_keyboard.flat(), messageId: found!.message_id ?? 0, text: found!.text! };
}

test("several users: invitation in Telegram, sign-in confirmed in the bot, two-factor still asked, unlink", async ({ page, request }) => {
  test.setTimeout(300_000);
  await request.post(`${TG}/test/reset`);
  const name = `Мария Телеграмова ${Date.now() % 10_000}`;
  const email = `tg-${Date.now()}@ryurik.local`;

  await login(page);
  await page.goto("/settings/integrations");
  await page.getByLabel("Токен бота").fill(TOKEN);
  await page.locator("form").filter({ has: page.getByLabel("Токен бота") }).getByRole("button", { name: "Сохранить и проверить" }).click();
  await expect(page.getByText("Бот @ryurik_test_bot на связи.")).toBeVisible({ timeout: 15_000 });

  await page.goto("/settings/users");
  await page.getByRole("button", { name: "Добавить" }).click();
  await page.getByLabel("Имя").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Создать" }).click();
  const password = (await page.getByTestId("secret-password").textContent())!.trim();
  await page.getByRole("button", { name: "Готово" }).click();
  await page.getByRole("button", { name: `Действия: ${name}` }).click();
  await page.getByRole("menuitem", { name: "Пригласить в Telegram" }).click();
  const invite = new URL(await page.getByTestId("invite-link").inputValue()).searchParams.get("start")!;
  await expect(async () => {
    await start(request, MARIA, invite);
    await expect.poll(async () => (await sent(request, MARIA)).map((m) => m.text).join("\n"), { timeout: 4000 }).toContain(`Готово, ${name}`);
  }).toPass({ timeout: 60_000 });
  await page.goto("/settings/users");
  await expect(page.getByTestId(`user-row-${email}`)).toContainText(`Telegram: @maria_${MARIA}`);
  await logout(page);

  // The endpoint alone gives nothing without an approved request.
  expect((await page.request.post("/api/auth/sign-in/username", { data: {}, headers: { origin: "http://127.0.0.1:3100" } })).status()).toBe(401);

  // A stranger's Telegram cannot use the request; the owner's can.
  let ask = await askToSignIn(page);
  expect((await new AxeBuilder({ page }).analyze()).violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
  await start(request, STRANGER, ask.arg);
  await said(request, STRANGER).toContain("не привязан");
  await press(request, STRANGER, `lg:${ask.id}:${ask.code}`);
  await start(request, MARIA, ask.arg);
  let offer = await offered(request, MARIA, ask.id);
  expect(offer.text).toContain(name);
  await expect(page).toHaveURL(/\/login/);
  await press(request, MARIA, `lg:${ask.id}:${ask.code}`, offer.messageId);
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 });
  await page.goto("/settings");
  await expect(page.getByText(email)).toBeVisible();
  await logout(page);

  // A wrong number ends the request.
  await request.post(`${TG}/test/reset`);
  ask = await askToSignIn(page);
  await start(request, MARIA, ask.arg);
  offer = await offered(request, MARIA, ask.id);
  const wrong = offer.buttons.find((b) => /^\d+$/.test(b.text) && b.text !== ask.code)!;
  await press(request, MARIA, wrong.callback_data!, offer.messageId);
  await expect(page.getByText("Вход отклонён в Telegram.")).toBeVisible({ timeout: 30_000 });
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);

  // With two-factor login on, Telegram replaces the password only.
  await login(page, email, password);
  await page.goto("/settings/security");
  await page.getByRole("button", { name: "Включить" }).click();
  await page.getByLabel("Текущий пароль").fill(password);
  await page.getByRole("button", { name: "Продолжить" }).click();
  const secret = (await page.getByTestId("totp-secret").textContent())!.trim();
  await page.getByLabel("2. Код из приложения").fill(totp(secret));
  await page.getByRole("button", { name: "Включить" }).click();
  await page.getByRole("button", { name: "Я сохранил коды" }).click();
  await logout(page);
  await request.post(`${TG}/test/reset`);
  ask = await askToSignIn(page);
  await start(request, MARIA, ask.arg);
  offer = await offered(request, MARIA, ask.id);
  await press(request, MARIA, `lg:${ask.id}:${ask.code}`, offer.messageId);
  await expect(page.getByText("Двухфакторная проверка")).toBeVisible({ timeout: 30_000 });
  expect((await page.context().cookies()).some((c) => c.name.endsWith("session_token") && c.value)).toBe(false);
  await page.getByLabel("Код из приложения").fill(totp(secret));
  await page.getByRole("button", { name: "Подтвердить" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await logout(page);

  // Another site cannot start a sign-in request.
  await request.post(`${TG}/test/reset`);
  ask = await askToSignIn(page);
  expect((await page.request.post("/api/auth/telegram-login/start", { data: {}, headers: { origin: "http://evil.example" } })).status()).toBe(403);

  // The admin unlinks the phone: it can no longer confirm anything.
  await login(page);
  await page.goto("/settings/users");
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: `Действия: ${name}` }).click();
  await page.getByRole("menuitem", { name: "Отвязать Telegram" }).click();
  await expect(page.getByTestId(`user-row-${email}`)).not.toContainText("Telegram:");
  await logout(page);
  await request.post(`${TG}/test/reset`);
  ask = await askToSignIn(page);
  await start(request, MARIA, ask.arg);
  await said(request, MARIA).toContain("не привязан");

  // An invitation can be withdrawn before anyone uses it.
  await login(page);
  await page.goto("/settings/users");
  await page.getByRole("button", { name: `Действия: ${name}` }).click();
  await page.getByRole("menuitem", { name: "Пригласить в Telegram" }).click();
  const second = new URL(await page.getByTestId("invite-link").inputValue()).searchParams.get("start")!;
  await page.getByRole("button", { name: "Готово" }).click();
  await expect(page.getByTestId(`user-row-${email}`)).toContainText("Приглашение в Telegram ждёт");
  await page.getByRole("button", { name: `Действия: ${name}` }).click();
  await page.getByRole("menuitem", { name: "Отозвать приглашение" }).click();
  await expect(page.getByTestId(`user-row-${email}`)).not.toContainText("Приглашение в Telegram ждёт");
  await start(request, MARIA, second);
  await said(request, MARIA).toContain("Код устарел");

  // A password reset unlinks Telegram as well.
  await page.getByRole("button", { name: `Действия: ${name}` }).click();
  await page.getByRole("menuitem", { name: "Пригласить в Telegram" }).click();
  const third = new URL(await page.getByTestId("invite-link").inputValue()).searchParams.get("start")!;
  await page.getByRole("button", { name: "Готово" }).click();
  await start(request, MARIA, third);
  await said(request, MARIA).toContain(`Готово, ${name}`);
  await page.reload();
  await expect(page.getByTestId(`user-row-${email}`)).toContainText("Telegram: @maria_");
  await page.getByRole("button", { name: `Действия: ${name}` }).click();
  await page.getByRole("menuitem", { name: "Сбросить пароль" }).click();
  await page.getByRole("button", { name: "Готово" }).click();
  await page.reload();
  await expect(page.getByTestId(`user-row-${email}`)).not.toContainText("Telegram:");
});
