import { expect, test, type Page } from "@playwright/test";
import { login, SHOTS } from "./helpers";

async function ensureClient(page: Page, name: string) {
  await page.goto(`/clients?q=${encodeURIComponent(name)}`);
  if (await page.getByRole("link", { name, exact: true }).first().isVisible().catch(() => false)) return;
  await page.getByRole("button", { name: "Контрагент", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Название", { exact: true }).fill(name);
  await dialog.getByRole("button", { name: "Создать" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

test("inbox without AI: manual triage creates a task for the chosen client", async ({ page }) => {
  await login(page);
  await ensureClient(page, "Лавка Сыров");
  await page.goto("/inbox");
  // Without AI the inbox does not nag about it: items are simply sorted by hand.
  await expect(page.getByText(/AI не подключён/)).toHaveCount(0);
  await page.getByLabel("Добавить во входящие").fill("Перезвонить Лавке Сыров по поводу отгрузки");
  await page.getByRole("button", { name: "Разобрать" }).click();
  await expect(page.getByRole("heading", { level: 2, name: /Перезвонить Лавке Сыров/ })).toBeVisible();
  await expect(page.getByText("Разбор вручную")).toBeVisible();

  await page.getByRole("radio", { name: "Существующий" }).click();
  await page.getByRole("combobox", { name: "Клиент из базы" }).click();
  await page.getByRole("option", { name: "Лавка Сыров" }).click();
  await page.getByRole("button", { name: "Действие", exact: true }).click();
  await page.getByLabel("Действие 1", { exact: true }).fill("Перезвонить по отгрузке");
  await page.getByRole("button", { name: "Принять" }).click();
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(page.getByText(/Готово: задача/)).toBeVisible();

  await page.goto("/clients?q=Лавка");
  await page.getByRole("link", { name: "Лавка Сыров" }).first().click();
  await page.getByRole("tab", { name: /Задачи/ }).click();
  await expect(page.getByTestId("task-Перезвонить по отгрузке")).toBeVisible();
});

test("inbox with Claude: key check, AI suggestion, edit and accept → task + event + feedback", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);
  await ensureClient(page, "Сырный Двор");

  await page.goto("/settings/integrations");
  await page.getByLabel("API-ключ").fill("sk-ant-test-key-0123456789abcdefghij");
  await page.locator("form").filter({ has: page.getByLabel("API-ключ") }).getByRole("button", { name: "Сохранить и проверить" }).click();
  await expect(page.getByText(/Ключ работает, модель Claude \(fake\) доступна/)).toBeVisible({ timeout: 15_000 });

  await page.goto("/settings/ai");
  await page.getByLabel("Что AI должен знать о компании").fill("Мы продаём сыры оптом.");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByText("Настройки AI сохранены")).toBeVisible();

  await page.goto("/inbox");
  await page.getByLabel("Добавить во входящие").fill("Звонил Иван из Сырный Двор: нужно КП до пятницы и встреча завтра в 15:00. Важно: доставка по утрам.");
  await page.getByRole("button", { name: "Разобрать" }).click();
  await expect(page.getByText("Предложение AI")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("article").getByText(/Клиент Сырный Двор просит коммерческое предложение/)).toBeVisible();
  await expect(page.getByText(/уверенность 95%/)).toBeVisible();
  await expect(page.getByLabel("Действие 1", { exact: true })).toHaveValue("Подготовить коммерческое предложение");
  await expect(page.getByLabel("Действие 2", { exact: true })).toHaveValue("Встреча с клиентом");
  await page.screenshot({ path: `${SHOTS}/inbox-ai-1440-light.png` });

  // Edit: rename the task, drop the note.
  await page.getByLabel("Действие 1", { exact: true }).fill("Отправить КП Сырному Двору");
  await page.getByRole("checkbox", { name: "Выполнить действие 3" }).click();
  await page.getByRole("button", { name: "Принять" }).click();
  await expect(page.getByText(/Готово: задача, событие/)).toBeVisible();

  await page.goto("/clients?q=Сырный");
  await page.getByRole("link", { name: "Сырный Двор" }).first().click();
  await expect(page.getByText(/Разбор: Клиент Сырный Двор/)).toBeVisible();
  await expect(page.getByRole("tabpanel", { name: "Лента" }).getByText(/Встреча с клиентом —/)).toBeVisible();
  await expect(page.getByText("Иван").first()).toBeVisible();
  await page.getByRole("tab", { name: /Задачи/ }).click();
  await expect(page.getByTestId("task-Отправить КП Сырному Двору")).toContainText("Завтра");

  await page.goto("/settings/ai");
  await expect(page.getByText(/1 сохранено/)).toBeVisible();
  await expect(page.getByText(/В этом месяце разобрано 1/)).toBeVisible();
});
