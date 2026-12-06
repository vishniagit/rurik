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
