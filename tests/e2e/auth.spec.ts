import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { NAV_MAIN } from "../../src/config/nav";
import { ADMIN, login, SHOTS } from "./helpers";

test("unauthenticated visit redirects to login", async ({ page }) => {
  await page.goto("/clients");
  await expect(page).toHaveURL(/\/login\?next=%2Fclients/);
});

test("wrong password shows a Russian error", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN.email);
  await page.getByLabel("Пароль").fill("definitely-wrong");
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page.locator("[data-slot=field-error]")).toHaveText("Неверный email или пароль.");
});

test("login page has no serious accessibility issues", async ({ page }) => {
  await page.goto("/login");
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
  await page.screenshot({ path: `${SHOTS}/login-1440-light.png` });
});

test("admin signs in, visits every section, signs out", async ({ page }) => {
  await login(page);
  await expect(page.getByRole("heading", { level: 1, name: "Сводка" })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/dashboard-1440-light.png` });
  // No AI key yet: the assistant is not in the menu at all.
  await expect(page.locator("[data-sidebar=sidebar]").getByRole("link", { name: "Помощник" })).toHaveCount(0);
  for (const item of NAV_MAIN.filter((i) => i.href !== "/assistant")) {
    await page.locator("[data-sidebar=sidebar]").getByRole("link", { name: item.title }).click();
    await expect(page).toHaveURL(new RegExp(item.href));
    await expect(page.getByRole("heading", { level: 1, name: item.title })).toBeVisible();
  }
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);

  await page.locator("[data-sidebar=sidebar]").getByRole("button", { name: new RegExp(ADMIN.name) }).click();
  await page.getByRole("menuitem", { name: "Выйти" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/inbox");
  await expect(page).toHaveURL(/\/login/);
});

test("command palette opens with Ctrl+K and navigates", async ({ page }) => {
  await login(page);
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder("Раздел, действие…").fill("календ");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/calendar/);
});

test("dark theme applies and is remembered", async ({ page }) => {
  await login(page);
  await page.goto("/settings");
  await page.getByRole("radio", { name: "Тёмная" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.goto("/inbox");
  await page.screenshot({ path: `${SHOTS}/inbox-1440-dark.png` });
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
});
