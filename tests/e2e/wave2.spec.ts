import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { ADMIN, login, logout } from "./helpers";

const AI_KEY = "sk-ant-test-key-0123456789abcdefghij";
const DADATA_KEY = "0123456789abcdef0123456789abcdef01234567";
const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date());

async function setAiKey(page: Page) {
  await page.goto("/settings/integrations");
  await page.getByLabel("API-ключ").fill(AI_KEY);
  await page.locator("form").filter({ has: page.getByLabel("API-ключ") }).getByRole("button", { name: "Сохранить и проверить" }).click();
  await expect(page.getByText(/Ключ работает, модель Claude \(fake\) доступна/)).toBeVisible({ timeout: 15_000 });
}

async function setDadata(page: Page) {
  await page.goto("/settings/integrations");
  await page.getByLabel("Ключ DaData").fill(DADATA_KEY);
  await page.locator("form").filter({ has: page.getByLabel("Ключ DaData") }).getByRole("button", { name: "Сохранить и проверить" }).click();
  await expect(page.getByText("Ключ работает: найдено «ПАО Сбербанк»")).toBeVisible({ timeout: 15_000 });
}

async function fillCompany(page: Page) {
  await page.goto("/settings/company");
  await page.getByLabel("ИНН", { exact: true }).fill("7707083893");
  await page.getByRole("button", { name: "Заполнить по ИНН" }).click();
  await expect(page.getByLabel("Краткое название")).toHaveValue("ПАО Сбербанк");
  await page.getByLabel("БИК").fill("044525225");
  await page.getByRole("button", { name: "Найти банк по БИК" }).click();
  await expect(page.getByLabel("Корр. счёт")).toHaveValue("30101810400000000225");
  await page.getByLabel("Расчётный счёт").fill("40702810900000000001");
  await page.getByRole("radio", { name: "С НДС" }).click();
  await page.getByRole("button", { name: "Сохранить реквизиты" }).click();
  await expect(page.getByText("Реквизиты сохранены")).toBeVisible();
}

async function newClient(page: Page, name: string, inn?: string) {
  await page.goto("/clients");
  await page.getByRole("button", { name: "Контрагент", exact: true }).click();
  const d = page.getByRole("dialog");
  if (inn) {
    await d.getByLabel("ИНН").fill(inn);
    await d.getByRole("button", { name: "Заполнить по ИНН" }).click();
    await expect(d.getByLabel("КПП")).not.toHaveValue("");
  }
  await d.getByLabel("Название", { exact: true }).fill(name);
  await d.getByRole("button", { name: "Создать" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return page.url();
}

function totp(secret: string, step = 0) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secret.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + step));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000)).padStart(6, "0");
}

test("DaData: requisites by ИНН, director on the card, liquidated warning", async ({ page }) => {
  await login(page);
  await setDadata(page);
  await newClient(page, "Реестровый", "7714000001");
  await expect(page.getByText("Петров Пётр Петрович")).toBeVisible();
  await expect(page.getByText("62.01")).toBeVisible();
  await newClient(page, "Закрытый", "7709999999");
  await expect(page.getByTestId("registry-status")).toHaveText("Ликвидирована");
});

test("billing: catalog → deal items → invoice PDF → partial and full payment → act; bank statement matches", async ({ page }) => {
  test.setTimeout(240_000);
  await login(page);
  await setDadata(page);
  await fillCompany(page);

  await page.goto("/billing/products");
  await page.getByRole("button", { name: "Услуга", exact: true }).click();
  let d = page.getByRole("dialog");
  await d.getByLabel("Наименование").fill("Настройка CRM");
  await d.getByLabel("Цена, ₽ (с НДС)").fill("12200");
  await d.getByLabel("Единица").fill("усл.");
  await d.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByRole("button", { name: "Настройка CRM" })).toBeVisible();

  const clientUrl = await newClient(page, "Финансовый Клиент", "7714000002");
  await page.getByRole("button", { name: "Сделка", exact: true }).click();
  d = page.getByRole("dialog");
  await d.getByLabel("Название", { exact: true }).fill("Внедрение");
  await d.getByRole("button", { name: "Создать" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("tab", { name: /Сделки/ }).click();
  await page.getByRole("link", { name: /Внедрение/ }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Внедрение" })).toBeVisible();

  await page.getByRole("button", { name: "Добавить позиции" }).click();
  await page.getByLabel("Позиция 1: наименование").fill("Настройка CRM");
  await expect(page.getByLabel("Позиция 1: цена")).toHaveValue("12200.00");
  await page.getByLabel("Позиция 1: количество").fill("2");
  await expect(page.getByTestId("lines-total")).toContainText("24 400,00");
  await expect(page.getByTestId("lines-total")).toContainText("НДС 22%: 4 400,00");
  await page.getByRole("button", { name: "Сохранить позиции" }).click();
  await expect(page.getByText("Позиции сохранены")).toBeVisible();
  await expect(page.getByText("24 400 ₽").first()).toBeVisible();

  await page.getByRole("button", { name: "Выставить счёт" }).click();
  d = page.getByRole("dialog");
  await d.getByRole("button", { name: "Создать счёт на оплату" }).click();
  await expect(page).toHaveURL(/\/billing\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1, name: /^Счёт № 1 от/ })).toBeVisible();
  const frame = page.locator("iframe");
  await expect(frame).toBeVisible();
  const pdf = await page.request.get((await frame.getAttribute("src"))!);
  expect(pdf.headers()["content-type"]).toContain("application/pdf");
  expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
  const docx = await page.request.get(`/api/billing/${page.url().split("/").pop()}/docx`);
  expect(docx.status()).toBe(200);

  await page.getByRole("button", { name: "Оплата" }).click();
  d = page.getByRole("dialog");
  await d.getByLabel("Сумма, ₽").fill("10000");
  await d.getByRole("button", { name: "Записать" }).click();
  await expect(page.getByText("Оплачен частично")).toBeVisible();
  await expect(page.getByText("Осталось оплатить: 14 400 ₽")).toBeVisible();
  await page.getByRole("button", { name: "Оплата" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Записать" }).click();
  await expect(page.getByText("Оплачен полностью")).toBeVisible();

  await page.getByRole("button", { name: "Ещё действия" }).click();
  await page.getByRole("menuitem", { name: "Акт на основании" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Создать акт/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Акт № 1 от/ })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("link", { name: /на основании: Счёт № 1/ })).toBeVisible();

  // Second invoice, paid through a bank statement that names it.
  await page.goto(clientUrl);
  await page.getByRole("button", { name: "Счёт", exact: true }).click();
  d = page.getByRole("dialog");
  await d.getByLabel("Позиция 1: наименование").fill("Поддержка");
  await d.getByLabel("Позиция 1: цена").fill("5000");
  await d.getByRole("button", { name: "Создать счёт на оплату" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Счёт № 2 от/ })).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Ещё действия" }).click();
  await page.getByRole("menuitem", { name: "Отметить отправленным" }).click();
  await expect(page.getByText("Статус обновлён")).toBeVisible();

  const [dd, mm, yyyy] = today().split("-").reverse();
  const statement = [
    "1CClientBankExchange", "ВерсияФормата=1.03", "Кодировка=Windows", "РасчСчет=40702810900000000001",
    "СекцияДокумент=Платежное поручение", "Номер=77", `Дата=${dd}.${mm}.${yyyy}`, "Сумма=5000.00", "ПлательщикСчет=40702810100000000777",
    "Плательщик1=ООО Финансовый Клиент", "ПлательщикИНН=0000000000", "ПолучательСчет=40702810900000000001", "НазначениеПлатежа=Оплата по счету № 2, НДС не облагается",
    "КонецДокумента", "КонецФайла", "",
  ].join("\r\n");
  await page.goto("/billing/payments");
  await page.getByTestId("bank-file").setInputFiles({ name: "kl_to_1c.txt", mimeType: "text/plain", buffer: Buffer.from(statement, "utf8") });
  await expect(page.getByText("Поступлений: 1, новых: 1, привязано к счетам: 1")).toBeVisible({ timeout: 20_000 });
  // Same file again: nothing doubles.
  await page.getByTestId("bank-file").setInputFiles({ name: "kl_to_1c.txt", mimeType: "text/plain", buffer: Buffer.from(statement, "utf8") });
  await expect(page.getByText("Поступлений: 1, новых: 0, привязано к счетам: 0")).toBeVisible({ timeout: 20_000 });

  await page.goto("/billing?kind=invoice&state=paid");
  await expect(page.getByRole("link", { name: "Счёт № 2" })).toBeVisible();
  await page.goto(clientUrl);
  await expect(page.getByTestId("client-debt")).toHaveText(/^0/);
});

test("automations: preset «новый клиент» creates an intro task", async ({ page }) => {
  await login(page);
  await page.goto("/settings/automations");
  await page.locator("div").filter({ hasText: /^Новый клиент → знакомство/ }).getByRole("button", { name: "Добавить" }).click();
  await expect(page.getByTestId("rule").filter({ hasText: "Новый клиент → знакомство" })).toBeVisible();
  await newClient(page, "Автоматный Клиент");
  await expect(async () => {
    await page.goto("/tasks?view=all&who=all");
    await expect(page.getByText("Познакомиться с «Автоматный Клиент» и уточнить потребности")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await page.goto("/settings/automations");
  await expect(page.getByText(/Автоматный Клиент: задача/)).toBeVisible();
});

test("assistant answers from the database and proposes a task", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);
  await setAiKey(page);
  await newClient(page, "Помощников Опт");
  await page.goto("/assistant");
  await page.getByLabel("Вопрос помощнику").fill("Что с «Помощников»?");
  await page.getByRole("button", { name: "Спросить" }).click();
  const answer = page.getByTestId("msg-assistant").last();
  await expect(answer).toContainText("Помощников Опт", { timeout: 30_000 });
  await expect(answer.getByRole("link", { name: "Помощников Опт" })).toHaveAttribute("href", /\/clients\/[0-9a-f-]{36}/);
  await expect(answer).toContainText("Ищу «Помощников»");

  await page.getByLabel("Вопрос помощнику").fill("Создай задачу позвонить клиенту");
  await page.getByRole("button", { name: "Спросить" }).click();
  const proposal = page.getByTestId("proposal").last();
  await expect(proposal).toContainText("Задача: Позвонить клиенту по оплате", { timeout: 30_000 });
  await proposal.getByRole("button", { name: "Создать" }).click();
  await expect(page.getByText("Задача создана")).toBeVisible();
  await expect(proposal).toContainText("Выполнено");
  await page.goto("/tasks?view=all");
  await expect(page.getByText("Позвонить клиенту по оплате")).toBeVisible();
  // The conversation is kept.
  await page.goto("/assistant");
  await expect(page.getByRole("link", { name: "Что с «Помощников»?" })).toBeVisible();
});

test("two-factor: enable with an authenticator code, then login asks for it", async ({ page }) => {
  test.setTimeout(120_000);
  const email = `tf-${Date.now()}@ryurik.local`;
  await login(page);
  await page.goto("/settings/users");
  await page.getByRole("button", { name: "Добавить" }).click();
  await page.getByLabel("Имя").fill("Двухфакторный");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Создать" }).click();
  const password = (await page.getByTestId("secret-password").textContent())!.trim();
  await page.getByRole("button", { name: "Готово" }).click();
  await logout(page);

  await login(page, email, password);
  await page.goto("/settings/security");
  await expect(page.getByText("это устройство")).toBeVisible();
  await page.getByRole("button", { name: "Включить" }).click();
  await page.getByLabel("Текущий пароль").fill(password);
  await page.getByRole("button", { name: "Продолжить" }).click();
  const secret = (await page.getByTestId("totp-secret").textContent())!.trim();
  await page.getByLabel("2. Код из приложения").fill(totp(secret));
  await page.getByRole("button", { name: "Включить" }).click();
  await expect(page.getByTestId("backup-codes").locator("li")).toHaveCount(10);
  await page.getByRole("button", { name: "Я сохранил коды" }).click();
  await expect(page.getByText("Включён", { exact: true })).toBeVisible();
  await logout(page);

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Пароль").fill(password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page.getByText("Двухфакторная проверка")).toBeVisible();
  await page.getByLabel("Код из приложения").fill("000000");
  await page.getByRole("button", { name: "Подтвердить" }).click();
  await expect(page.getByText(/Неверный код/)).toBeVisible();
  await page.getByLabel("Код из приложения").fill(totp(secret));
  await page.getByRole("button", { name: "Подтвердить" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
});

test("mandatory 2FA keeps users on the security page until they enable it", async ({ page }) => {
  await login(page);
  await page.goto("/settings/security");
  await page.getByLabel("Обязательный двухфакторный вход для всех").click();
  await expect(page.getByText("Теперь всем сотрудникам нужно включить двухфакторный вход")).toBeVisible();
  await page.goto("/clients");
  await expect(page).toHaveURL(/\/settings\/security\?required=1/);
  await expect(page.getByRole("alert").filter({ hasText: "Администратор включил обязательный" })).toBeVisible();
  await page.getByLabel("Обязательный двухфакторный вход для всех").click();
  await expect(page.getByText("Двухфакторный вход — по желанию")).toBeVisible();
  await page.goto("/clients");
  await expect(page).toHaveURL(/\/clients$/);
});

test("alerts: self-check lists components; off-site backup to a local restic repo restores", async ({ page }) => {
  test.setTimeout(240_000);
  await login(page);
  await page.goto("/settings/alerts");
  await page.getByRole("button", { name: "Проверить сейчас" }).click();
  await expect(page.getByTestId("check-worker")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("check-worker").getByLabel("в порядке")).toBeVisible();
  await expect(page.getByTestId("check-app")).toBeVisible();

  await page.goto("/settings/backups");
  await page.getByLabel("Отправлять копию каждую ночь").click();
  await page.getByRole("radio", { name: "Папка / диск" }).click();
  await page.getByLabel("Папка", { exact: true }).fill("/srv/ryurik/backups-e2e/offsite-repo");
  await page.getByLabel("Пароль копий").fill("e2e-restic-password-1234");
  await page.locator("form, div").filter({ has: page.getByLabel("Пароль копий") }).getByRole("button", { name: "Сохранить" }).last().click();
  await expect(page.getByText("Настройки внешней копии сохранены")).toBeVisible();
  await page.getByRole("button", { name: "Проверить хранилище" }).click();
  await expect(page.locator("#main").getByText("Хранилище создано и готово к работе")).toBeVisible({ timeout: 60_000 });

  await page.getByRole("button", { name: "Создать копию сейчас" }).click();
  await expect(async () => {
    await page.reload();
    await expect(page.getByText(/Копия отправлена, снимков в хранилище: 1/)).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 120_000 });
  const env = { ...process.env, RESTIC_REPOSITORY: "/srv/ryurik/backups-e2e/offsite-repo", RESTIC_PASSWORD: "e2e-restic-password-1234", RESTIC_CACHE_DIR: "/srv/ryurik/backups-e2e/restic-cache" };
  const dump = execFileSync("/srv/ryurik/bin/restic", ["dump", "latest", "/srv/ryurik/backups-e2e/offsite/db.dump"], { env, maxBuffer: 256 * 1024 * 1024 });
  expect(dump.subarray(0, 5).toString()).toBe("PGDMP");
});

test("PWA: share target puts shared text into «Входящие»; manifest has shortcuts", async ({ page }) => {
  await login(page);
  const m = await (await page.request.get("/manifest.webmanifest")).json();
  expect(m.share_target.action).toBe("/share");
  expect(m.shortcuts.map((s: { url: string }) => s.url)).toContain("/tasks?new=1");
  const res = await page.request.post("/share", { multipart: { title: "Ссылка от клиента", text: "Посмотрите прайс https://example.com/price" }, maxRedirects: 0 });
  expect(res.status()).toBe(303);
  expect(res.headers()["location"]).toMatch(/^\/inbox\/[0-9a-f-]{36}$/);
  await page.goto(res.headers()["location"]);
  await expect(page.getByRole("heading", { level: 2, name: "Ссылка от клиента" })).toBeVisible();
  await page.goto("/tasks?new=1");
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("security page lists this device for the admin too", async ({ page }) => {
  await login(page, ADMIN.email, ADMIN.password);
  await page.goto("/settings/security");
  await expect(page.getByText("это устройство")).toBeVisible();
  await expect(page.getByText("Правило для команды")).toBeVisible();
});
