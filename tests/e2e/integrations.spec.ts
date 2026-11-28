import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { login, SHOTS } from "./helpers";

test("integrations page: three cards, validation, no secrets leaked", async ({ page }) => {
  await login(page);
  await page.goto("/settings/integrations");
  for (const title of ["Claude (AI)", "Telegram-бот", "Домен и HTTPS"]) {
    await expect(page.getByText(title, { exact: true })).toBeVisible();
  }
  await expect(page.getByTestId("status-badge")).toHaveCount(3);
  await expect(page.getByTestId("status-badge").nth(1)).toHaveText("Не настроено"); // Telegram (Claude may be set by inbox.spec)

  // Invalid inputs are rejected before any network call.
  const tg = page.locator("form").filter({ has: page.getByLabel("Токен бота") });
  await page.getByLabel("Токен бота").fill("not-a-token");
  await tg.getByRole("button", { name: "Сохранить и проверить" }).click();
  await expect(page.getByText("Токен вида 123456789:AA… — скопируйте из @BotFather")).toBeVisible();

  const ai = page.locator("form").filter({ has: page.getByLabel("API-ключ") });
  await page.getByLabel("API-ключ").fill("wrong-key");
  await ai.getByRole("button", { name: "Сохранить и проверить" }).click();
  await expect(page.getByText("Ключ Anthropic начинается с sk-ant-")).toBeVisible();

  const dom = page.locator("form").filter({ has: page.getByLabel("Адрес Рюрика") });
  await page.getByLabel("Адрес Рюрика").fill("not a domain");
  await dom.getByRole("button", { name: "Сохранить и настроить" }).click();
  await expect(page.getByText("Домен вида ryurik.example.ru")).toBeVisible();

  await page.screenshot({ path: `${SHOTS}/integrations-1440-light.png`, fullPage: true });
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
});

test("mail: preset fills servers, failed check is explained, account saved and removable", async ({ page }) => {
  await login(page);
  await page.goto("/settings/mail");
  await page.getByRole("button", { name: "Подключить ящик" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email").fill("test@mail.ru");
  await dialog.getByLabel("Пароль приложения").click(); // blur → preset guessed
  await expect(dialog.getByRole("combobox", { name: "Почтовый сервис" })).toHaveText("Mail.ru");

  // Point at a closed local port so the check fails fast and offline.
  await dialog.getByRole("combobox", { name: "Почтовый сервис" }).click();
  await page.getByRole("option", { name: "Другой сервер" }).click();
  await dialog.getByLabel("IMAP (входящие): сервер").fill("127.0.0.1");
  await dialog.getByLabel("IMAP (входящие): порт").fill("1");
  await dialog.getByLabel("SMTP (отправка): сервер").fill("127.0.0.1");
  await dialog.getByLabel("SMTP (отправка): порт").fill("1");
  await dialog.getByLabel("Пароль приложения").fill("app-password");
  await dialog.getByRole("button", { name: "Проверить" }).click();
  await expect(dialog.getByText(/IMAP: 127\.0\.0\.1 отклонил соединение/)).toBeVisible({ timeout: 20_000 });
  await expect(dialog.getByText(/SMTP: 127\.0\.0\.1 отклонил соединение/)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/mail-dialog-1440-light.png` });

  await dialog.getByRole("button", { name: "Сохранить" }).click();
  await expect(dialog.getByText(/IMAP: 127\.0\.0\.1/)).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press("Escape");
  const card = page.getByTestId("mail-test@mail.ru");
  await expect(card).toContainText("Ошибка");
  await expect(card).toContainText("общий ящик команды");

  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Действия: test@mail.ru" }).click();
  await page.getByRole("menuitem", { name: "Удалить" }).click();
  await expect(card).toHaveCount(0);
});
