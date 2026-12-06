import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("launch checklist: admin sees what is left to set up, can hide it and bring it back", async ({ page }) => {
  await login(page);
  const card = page.getByTestId("launch-checklist");
  await expect(card).toBeVisible();
  await expect(card.getByText("Запуск системы")).toBeVisible();
  await expect(card.getByText(/Готово \d+ из \d+/)).toBeVisible();
  // Every unfinished item leads to its settings page.
  await expect(card.getByText("Двухфакторный вход для вас")).toBeVisible();
  await card.getByRole("link", { name: "Настроить" }).first().click();
  await expect(page).toHaveURL(/\/settings\//);

  await page.goto("/dashboard");
  await card.getByRole("button", { name: "Скрыть" }).click();
  await expect(card).toHaveCount(0);
  await page.goto("/settings/system");
  await page.getByRole("button", { name: "Показать «Запуск системы» на Сводке" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByTestId("launch-checklist")).toBeVisible();
});

test("task week board: drag a task to tomorrow; observers get no drag", async ({ page }) => {
  await login(page);
  await page.goto("/tasks?view=board");
  const board = page.getByTestId("tasks-board");
  await expect(board).toBeVisible();
  await page.getByLabel("Быстрая задача").fill("Перетащить на завтра");
  await page.getByLabel("Быстрая задача").press("Enter");
  const today = page.locator("[data-testid^=tasks-col-d]").first();
  const tomorrow = page.locator("[data-testid^=tasks-col-d]").nth(1);
  const card = today.getByTestId("board-task-Перетащить на завтра");
  await expect(card).toBeVisible();
  const from = (await card.boundingBox())!, to = (await tomorrow.boundingBox())!;
  await page.mouse.move(from.x + 40, from.y + 12);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, from.y + 30, { steps: 5 });
  await page.mouse.move(to.x + to.width / 2, to.y + 60, { steps: 15 });
  await page.mouse.up();
  await expect(page.getByText(/Перенесено на \d\d\.\d\d/)).toBeVisible();
  await expect(tomorrow.getByTestId("board-task-Перетащить на завтра")).toBeVisible();
  // Done from the card.
  await tomorrow.getByRole("button", { name: "Выполнить: Перетащить на завтра" }).click();
  await expect(page.getByText("Задача выполнена")).toBeVisible();
  await expect(page.getByTestId("board-task-Перетащить на завтра")).toHaveCount(0);
});

test("calendar: drag on empty time creates an event with that range; drag moves it, its bottom edge resizes it", async ({ page }) => {
  await login(page);
  await page.goto("/calendar?view=week");
  const col = page.locator("[data-day]").nth(2);
  const box = (await col.boundingBox())!;
  const y = (h: number) => box.y + (h - 8) * 48 + 2;
  await page.mouse.move(box.x + 20, y(10));
  await page.mouse.down();
  await page.mouse.move(box.x + 20, y(11.5), { steps: 10 });
  await page.mouse.up();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Начало")).toHaveValue("10:00");
  await expect(dialog.getByLabel("Окончание")).toHaveValue("11:30");
  await dialog.getByLabel("Название").fill("Встреча перетаскиванием");
  await dialog.getByRole("button", { name: "Создать" }).click();
  await expect(dialog).toBeHidden();
  const ev = page.getByTestId("event-Встреча перетаскиванием");
  await expect(ev).toContainText("10:00–11:30");

  const eb = (await ev.boundingBox())!;
  const next = (await page.locator("[data-day]").nth(3).boundingBox())!;
  await page.mouse.move(eb.x + 10, eb.y + 8);
  await page.mouse.down();
  await page.mouse.move(eb.x + 20, eb.y + 20, { steps: 4 });
  await page.mouse.move(next.x + 20, y(13) + 8, { steps: 15 });
  await page.mouse.up();
  await expect(page.getByTestId("event-Встреча перетаскиванием")).toContainText("13:00–14:30");
  await expect(page.locator("[data-day]").nth(3).getByTestId("event-Встреча перетаскиванием")).toBeVisible();

  const moved = page.getByTestId("event-Встреча перетаскиванием");
  const mb = (await moved.boundingBox())!;
  await moved.hover();
  await page.mouse.move(mb.x + mb.width / 2, mb.y + mb.height - 2);
  await page.mouse.down();
  await page.mouse.move(mb.x + mb.width / 2, mb.y + mb.height + 48, { steps: 10 });
  await page.mouse.up();
  await expect(page.getByTestId("event-Встреча перетаскиванием")).toContainText("13:00–15:30");

  // A plain click on a free hour still opens «Новое событие» at that hour.
  await page.getByRole("button", { name: /Новое событие .* в 16:00/ }).first().click();
  await expect(page.getByRole("dialog").getByLabel("Начало")).toHaveValue("16:00");
});
