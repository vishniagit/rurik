import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { login, settle, SHOTS } from "./helpers";

async function createClient(page: Page, name: string, inn?: string) {
  await page.goto("/clients");
  await page.getByRole("button", { name: "Контрагент", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Название", { exact: true }).fill(name);
  if (inn) await dialog.getByLabel("ИНН").fill(inn);
  await dialog.getByLabel("Телефон").fill("+7 900 123-45-67");
  await dialog.getByRole("button", { name: "Создать" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

test("client card: create, note, contact, task, duplicate INN guard", async ({ page }) => {
  await login(page);
  await createClient(page, "ООО Ромашка", "7701234567");

  await page.getByLabel("Новая заметка").fill("Договорились о поставке в декабре");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByText("Договорились о поставке в декабре", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Добавить контакт" }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("Имя").fill("Иван Петров");
  await dialog.getByLabel("Должность").fill("Закупщик");
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Иван Петров").first()).toBeVisible();

  await page.getByRole("button", { name: "Задача", exact: true }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Что сделать").fill("Позвонить Ивану");
  await dialog.getByRole("button", { name: "Создать" }).click();
  await page.getByRole("tab", { name: /Задачи/ }).click();
  await expect(page.getByTestId("task-Позвонить Ивану")).toBeVisible();
  await page.getByRole("checkbox", { name: "Выполнить: Позвонить Ивану" }).click();
  await expect(page.getByRole("checkbox", { name: "Вернуть в работу: Позвонить Ивану" })).toBeVisible();
  await page.getByRole("tab", { name: /Лента/ }).click();
  await expect(page.getByText(/Задача выполнена/)).toBeVisible();
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/client-card-1440-light.png`, fullPage: false });
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);

  // Same INN is refused.
  await page.goto("/clients");
  await page.getByRole("button", { name: "Контрагент", exact: true }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Название", { exact: true }).fill("Ромашка-дубль");
  await dialog.getByLabel("ИНН").fill("7701234567");
  await dialog.getByRole("button", { name: "Создать" }).click();
  await expect(dialog.getByText(/Клиент с этим ИНН уже есть: ООО Ромашка/)).toBeVisible();
});

test("clients list: search by INN and phone digits, Ctrl+K finds client", async ({ page }) => {
  await login(page);
  await createClient(page, "ИП Васильков", "500100732259");
  await page.goto("/clients");
  await page.getByLabel("Поиск клиентов").fill("732259");
  await expect(page).toHaveURL(/q=732259/);
  await expect(page.getByRole("link", { name: "ИП Васильков" }).first()).toBeVisible();
  await page.getByLabel("Поиск клиентов").fill("нет-такого");
  await expect(page.getByText("Никого не нашли")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/clients-empty-search.png` });

  await page.keyboard.press("Control+k");
  await page.getByPlaceholder(/Клиент, сделка/).fill("Васильк");
  await page.getByRole("option", { name: /ИП Васильков/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "ИП Васильков" })).toBeVisible();
});

test("deals board: create a deal and drag it to the next stage", async ({ page }) => {
  await login(page);
  await createClient(page, "АО Лютик");
  await page.goto("/deals");
  await page.getByRole("button", { name: "Новая сделка: Новая" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Название").fill("Поставка весна");
  await dialog.getByRole("combobox", { name: "Клиент" }).click();
  await page.getByRole("option", { name: "АО Лютик" }).click();
  await dialog.getByLabel("Сумма, ₽").fill("150 000");
  await dialog.getByRole("button", { name: "Создать" }).click();

  const card = page.getByTestId("deal-Поставка весна");
  await expect(page.getByRole("region", { name: "Новая" }).getByText("Поставка весна")).toBeVisible();
  const target = page.getByRole("region", { name: "Переговоры" });
  const from = await card.boundingBox();
  const to = await target.boundingBox();
  await page.mouse.move(from!.x + 20, from!.y + 20);
  await page.mouse.down();
  await page.mouse.move(from!.x + 40, from!.y + 30, { steps: 5 });
  await page.mouse.move(to!.x + to!.width / 2, to!.y + 120, { steps: 15 });
  await page.mouse.up();
  await expect(target.getByText("Поставка весна")).toBeVisible();
  await page.waitForTimeout(800);
  await page.reload();
  await expect(page.getByRole("region", { name: "Переговоры" }).getByText("Поставка весна")).toBeVisible();
  await expect(page.getByText(/150\s000\s₽/).first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/deals-1440-light.png` });

  await page.goto("/clients");
  await expect(page.getByRole("row", { name: /АО Лютик/ })).toContainText("1 / 0");
  await page.getByRole("link", { name: "АО Лютик" }).first().click();
  await expect(page.getByText(/«Поставка весна» → Переговоры/)).toBeVisible();
});

test("tasks: quick add for today, filters", async ({ page }) => {
  await login(page);
  await page.goto("/tasks");
  await page.getByLabel("Быстрая задача").fill("Отправить КП");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("task-Отправить КП")).toBeVisible();
  await expect(page.getByTestId("task-Отправить КП")).toContainText("Сегодня");
  await page.getByRole("checkbox", { name: "Выполнить: Отправить КП" }).click();
  await expect(page.getByRole("checkbox", { name: "Вернуть в работу: Отправить КП" })).toBeVisible();
  await page.getByRole("button", { name: "Готово" }).click();
  await expect(page).toHaveURL(/view=done/);
  await expect(page.getByTestId("task-Отправить КП")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/tasks-1440-light.png` });
});

test("pipeline settings: add a stage, it appears on the board", async ({ page }) => {
  await login(page);
  await page.goto("/settings/pipeline");
  await page.getByRole("button", { name: "Этап", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Название").fill("Согласование");
  await page.getByRole("dialog").getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Согласование")).toBeVisible();
  await page.goto("/deals");
  await expect(page.getByRole("region", { name: "Согласование" })).toBeVisible();
});

test("appearance: accent colour is applied and remembered", async ({ page }) => {
  await login(page);
  await page.goto("/settings");
  await page.getByRole("radio", { name: "Изумруд" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-accent", "emerald");
  await page.getByRole("radio", { name: "Плотно" }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-accent", "emerald");
  await expect(page.locator("html")).toHaveAttribute("data-density", "compact");
  await page.screenshot({ path: `${SHOTS}/settings-emerald.png` });
  await page.getByRole("radio", { name: "Деловой синий" }).click();
  await page.getByRole("radio", { name: "Просторно" }).click();
});
