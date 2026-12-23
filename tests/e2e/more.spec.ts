import { expect, test, type Page } from "@playwright/test";
import { login, SHOTS } from "./helpers";

async function newClient(page: Page, name: string, extra?: (d: ReturnType<Page["getByRole"]>) => Promise<void>) {
  await page.goto("/clients");
  await page.getByRole("button", { name: "Контрагент", exact: true }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Название", { exact: true }).fill(name);
  if (extra) await extra(d);
  await d.getByRole("button", { name: "Создать" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return page.url();
}

test("recurring task creates the next occurrence when done", async ({ page }) => {
  await login(page);
  await page.goto("/tasks?view=all");
  await page.getByRole("button", { name: "Подробнее" }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Что сделать").fill("Сверка остатков");
  await d.getByLabel("Срок").fill(new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date()));
  await d.getByRole("combobox", { name: "Повторять" }).click();
  await page.getByRole("option", { name: "Каждую неделю" }).click();
  await d.getByRole("button", { name: "Создать" }).click();
  await expect(page.getByTestId("task-Сверка остатков")).toContainText("еженедельно");
  await page.getByRole("checkbox", { name: "Выполнить: Сверка остатков" }).click();
  await expect(page.getByRole("checkbox", { name: "Выполнить: Сверка остатков" })).toBeVisible();
  await expect(page.getByTestId("task-Сверка остатков")).toContainText(/еженедельно/);
});

test("merge duplicate clients moves everything into one card", async ({ page }) => {
  await login(page);
  await newClient(page, "Дубль Альфа");
  await page.getByLabel("Новая заметка").fill("Заметка у дубля");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByText("Заметка у дубля", { exact: true })).toBeVisible();
  await newClient(page, "Альфа Основной");
  await page.goto("/clients?q=Дубль");
  await page.getByRole("link", { name: "Дубль Альфа" }).first().click();
  await page.getByRole("button", { name: "Ещё действия" }).click();
  await page.getByRole("menuitem", { name: "Объединить с дублем…" }).click();
  await page.getByRole("dialog").getByRole("combobox", { name: "Оставить карточку" }).click();
  await page.getByRole("option", { name: "Альфа Основной" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Объединить" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Альфа Основной" })).toBeVisible();
  await expect(page.getByText("Заметка у дубля", { exact: true })).toBeVisible();
  await expect(page.getByText(/Объединён с «Дубль Альфа»/)).toBeVisible();
  await page.goto("/clients?q=Дубль");
  await expect(page.getByText("Никого не нашли")).toBeVisible();
});

test("contacts directory, reports page, AI client brief", async ({ page }) => {
  await login(page);
  await newClient(page, "Контактный Клиент");
  await page.getByRole("button", { name: "Добавить контакт" }).click();
  await page.getByRole("dialog").getByLabel("Имя").fill("Ольга Снабженцева");
  await page.getByRole("dialog").getByLabel("Телефон").fill("+7 916 111-22-33");
  await page.getByRole("dialog").getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Контакт добавлен")).toBeVisible();
  await page.goto("/clients/contacts?q=Снабж");
  await expect(page.getByRole("cell", { name: /Ольга Снабженцева/ })).toBeVisible();
  await page.getByRole("link", { name: "Контактный Клиент" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Контактный Клиент" })).toBeVisible();

  // AI brief (fake Claude endpoint; key may be set by earlier specs — set it to be sure).
  const url = page.url();
  await page.goto("/settings/integrations");
  await page.getByLabel("API-ключ").fill("sk-ant-test-key-0123456789abcdefghij");
  await page.locator("form").filter({ has: page.getByLabel("API-ключ") }).getByRole("button", { name: "Сохранить и проверить" }).click();
  await expect(page.getByText(/Ключ работает/)).toBeVisible({ timeout: 15_000 });
  await page.goto(url);
  await page.getByRole("button", { name: "Получить" }).click();
  await expect(page.getByTestId("client-brief")).toContainText("Следующий шаг");

  await page.goto("/reports");
  await expect(page.getByRole("heading", { level: 1, name: "Отчёты" })).toBeVisible();
  await expect(page.getByText("Выручка по выигранным сделкам")).toBeVisible();
  await expect(page.getByText("Давно не связывались")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/reports-1440-light.png`, fullPage: true });
});
