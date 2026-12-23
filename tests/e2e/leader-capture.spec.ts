import { LEADER_FOCUS } from "../../src/app/m/mode";
import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test.use({ viewport: { width: 360, height: 800 }, hasTouch: true });

test.skip(LEADER_FOCUS, "Расширенные разделы руководителя временно отключены");

test("leader records a client fact and a dated next step from home", async ({ page }) => {
  const name = `Линия ${Date.now()}`;
  await login(page);
  await page.goto("/clients");
  await page.getByRole("button", { name: "Контрагент", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Название", { exact: true }).fill(name);
  await dialog.getByRole("button", { name: "Создать" }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();

  await page.goto("/m");
  const box = page.getByRole("region", { name: "Быстрая запись" });
  await box.getByRole("button", { name: "Память клиента" }).click();
  const fact = "Расчёты согласует Анна по пятницам в 12:00";
  await box.getByLabel("Запись в память клиента").fill(fact);
  await box.getByText("Сохранить в память").click();
  await expect(box.getByText(/Выберите клиента/)).toBeVisible();
  await box.getByLabel("Поиск клиента").fill(name);
  await box.getByRole("button", { name }).click();
  await box.getByText("Добавить задачу").click();
  await box.getByLabel("Следующий шаг", { exact: true }).fill("Завтра в 15:00 отправить расчёт");
  await expect(box.getByText(/15:00/)).toBeVisible();
  await box.getByText("Сохранить запись и задачу").click();
  await box.getByRole("link", { name: /Запись и задача сохранены/ }).click();
  const memory = page.getByRole("region", { name: "Заметки" });
  await expect(memory.getByText(fact)).toBeVisible();
  await expect(page.getByText(/отправить расчёт/i).first()).toBeVisible();
  await memory.getByLabel("Поиск по памяти").fill("нет совпадения");
  await expect(memory.getByText("Совпадений нет")).toBeVisible();
  await memory.getByLabel("Поиск по памяти").fill("расчеты");
  await expect(memory.getByText(fact)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
