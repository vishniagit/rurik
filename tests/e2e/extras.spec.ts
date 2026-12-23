import { expect, test } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { login, SHOTS } from "./helpers";

test("dashboard shows tiles and links into sections", async ({ page }) => {
  await login(page);
  await expect(page.getByRole("heading", { level: 1, name: "Сводка" })).toBeVisible();
  for (const t of ["Разобрать", "Непрочитанные", "Задачи на сегодня", "Выиграно в месяце", "Новые клиенты"]) await expect(page.getByText(t, { exact: true })).toBeVisible();
  await expect(page.getByText("Мои дела на сегодня")).toBeVisible();
  await expect(page.getByText("Воронка", { exact: true })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/dashboard-1440-light.png` });
});

test("deal page links tasks, notes and documents to the deal", async ({ page }) => {
  await login(page);
  await page.goto("/clients");
  await page.getByRole("button", { name: "Контрагент", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Название", { exact: true }).fill("Деловой Клиент");
  await page.getByRole("dialog").getByRole("button", { name: "Создать" }).click();
  await page.getByRole("button", { name: "Сделка", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Название").fill("Годовой контракт");
  await page.getByRole("dialog").getByLabel("Сумма, ₽").fill("1200000");
  await page.getByRole("dialog").getByRole("button", { name: "Создать" }).click();
  await page.getByRole("tab", { name: /Сделки/ }).click();
  await page.getByRole("tabpanel", { name: /Сделки/ }).getByRole("link", { name: /Годовой контракт/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Годовой контракт" })).toBeVisible();
  await expect(page.getByText(/1\s200\s000\s₽/).first()).toBeVisible();

  await page.getByRole("button", { name: "Задача", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Что сделать").fill("Согласовать спецификацию");
  await page.getByRole("dialog").getByRole("button", { name: "Создать" }).click();
  await expect(page.getByTestId("task-Согласовать спецификацию")).toBeVisible();
  await page.getByLabel("Заметка по сделке").fill("Клиент просит отсрочку 30 дней");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByText("Клиент просит отсрочку 30 дней").first()).toBeVisible();
  await page.locator('input[data-testid="file-input"]').first().setInputFiles("tests/fixtures/dogovor.pdf");
  await expect(page.getByRole("link", { name: /dogovor\.pdf/ })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/deal-1440-light.png` });

  // Stage change from the header.
  await page.getByRole("button", { name: /Новая — изменить этап/ }).click();
  await page.getByRole("menuitemradio", { name: "Переговоры" }).click();
  await expect(page.getByRole("button", { name: /Переговоры — изменить этап/ })).toBeVisible();

  // Document knows its deal.
  await page.getByRole("link", { name: /dogovor\.pdf/ }).click();
  await expect(page.getByRole("link", { name: "Сделка: Годовой контракт" })).toBeVisible();
});

test("Ctrl+K finds a document by text inside it", async ({ page }) => {
  await login(page);
  await page.goto("/documents");
  await page.getByTestId("file-input").setInputFiles("tests/fixtures/dogovor.pdf");
  await expect(async () => {
    await page.keyboard.press("Control+k");
    await page.getByPlaceholder(/Клиент, сделка/).fill("пармезан");
    await expect(page.getByRole("option", { name: /dogovor\.pdf/ }).first()).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 60_000 });
});

test("templates, CSV import/export, audit log", async ({ page, request }) => {
  await login(page);
  await page.goto("/settings/templates");
  await expect(page.getByLabel("Название шаблона").first()).toHaveValue("Коммерческое предложение");
  await page.getByRole("button", { name: "Шаблон", exact: true }).click();
  await page.getByLabel("Название шаблона").last().fill("Напоминание об оплате");
  await page.getByLabel("Текст").last().fill("Добрый день, {контакт}! Напоминаем об оплате для {клиент}.");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByText("Шаблоны сохранены")).toBeVisible();

  writeFileSync("test-results/clients.csv", "﻿Наименование;ИНН;Телефон;Email;Теги\r\nООО Импортёр;7707083893;+7 495 000-00-00;info@importer.ru;опт, импорт\r\nИП Смирнов;770412345678;;;\r\nООО Импортёр;7707083893;;;\r\n");
  await page.goto("/settings/import");
  await page.getByTestId("import-file").setInputFiles("test-results/clients.csv");
  await expect(page.getByRole("combobox", { name: "Колонка Наименование" })).toHaveText("Название");
  await page.getByRole("button", { name: "Импортировать" }).click();
  await expect(page.getByRole("status")).toContainText("Создано: 2");
  await page.goto("/clients?q=Импортёр");
  await expect(page.getByRole("link", { name: "ООО Импортёр" }).first()).toBeVisible();

  const csv = await (await page.request.get("/api/clients/export")).text();
  expect(csv).toContain("ООО Импортёр;Компания;;7707083893");
  expect(request).toBeTruthy();

  await page.goto("/settings/audit");
  await expect(page.getByRole("cell", { name: "Импорт клиентов" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Экспорт клиентов" })).toBeVisible();
});

test("backups and system status", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);
  await page.goto("/settings/system");
  await expect(page.getByText("Фоновый обработчик — работает")).toBeVisible({ timeout: 30_000 });
  await page.goto("/settings/backups");
  await page.getByRole("button", { name: "Создать копию сейчас" }).click();
  await expect(async () => {
    await page.reload();
    await expect(page.getByText(/Копия .* создана/)).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 60_000 });
  await expect(page.locator('[data-testid^="backup-"]').first()).toContainText("база");
  await expect(page.getByText("не завершена")).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/settings-backups.png` });
});
