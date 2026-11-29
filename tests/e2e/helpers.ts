import { expect, type Page } from "@playwright/test";

export const ADMIN = { email: "e2e-admin@ryurik.local", name: "Админ Тестов", password: "e2e-admin-password-42" };
export const SHOTS = "docs/reports/P0";

export async function login(page: Page, email = ADMIN.email, password = ADMIN.password) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Пароль").fill(password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

export async function logout(page: Page) {
  await page.context().clearCookies();
}
