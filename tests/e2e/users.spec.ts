import { expect, test } from "@playwright/test";
import { login, logout, SHOTS } from "./helpers";

test("admin creates a manager; manager cannot manage users", async ({ page }) => {
  const email = `manager-${Date.now()}@ryurik.local`;
  await login(page);
  await page.goto("/settings/users");
  await page.getByRole("button", { name: "Добавить" }).click();
  await page.getByLabel("Имя").fill("Мария Менеджерова");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Создать" }).click();
  const password = (await page.getByTestId("secret-password").textContent())!.trim();
  expect(password).toHaveLength(14);
  await page.getByRole("button", { name: "Готово" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByTestId(`user-row-${email}`)).toContainText("Менеджер");
  await page.screenshot({ path: `${SHOTS}/users-1440-light.png` });

  // Last-admin guard: the only admin cannot demote themself.
  await page.getByRole("button", { name: "Действия: Админ Тестов" }).click();
  await page.getByRole("menuitemradio", { name: "Менеджер" }).click();
  await expect(page.getByText("Нельзя понизить последнего администратора")).toBeVisible();

  await logout(page);
  await login(page, email, password);
  await expect(page.getByRole("navigation", { name: "Разделы настроек" }).getByRole("link", { name: "Пользователи" })).toHaveCount(0);
  await page.goto("/settings/users");
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(page.getByText("Нет доступа к этому разделу")).toBeVisible();
});

test("deactivated user cannot sign in", async ({ page }) => {
  const email = `off-${Date.now()}@ryurik.local`;
  await login(page);
  await page.goto("/settings/users");
  await page.getByRole("button", { name: "Добавить" }).click();
  await page.getByLabel("Имя").fill("Отключаемый");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Создать" }).click();
  const password = (await page.getByTestId("secret-password").textContent())!.trim();
  await page.getByRole("button", { name: "Готово" }).click();
  await page.getByRole("button", { name: "Действия: Отключаемый" }).click();
  await page.getByRole("menuitem", { name: "Отключить" }).click();
  await expect(page.getByTestId(`user-row-${email}`)).toContainText("Отключён");

  await logout(page);
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Пароль").fill(password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page.locator("[data-slot=field-error]")).toContainText("отключена");
});
