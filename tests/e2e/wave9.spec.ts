import { expect, test } from "@playwright/test";
import { login } from "./helpers";

const AI_KEY = "sk-ant-test-key-0123456789abcdefghij";

test("with AI switched off the interface has no AI features, and the basics work", async ({ page }) => {
  test.setTimeout(180_000);
  await login(page);
  await page.goto("/settings/integrations");
  await page.getByLabel("API-ключ").fill(AI_KEY);
  await page.locator("form").filter({ has: page.getByLabel("API-ключ") }).getByRole("button", { name: "Сохранить и проверить" }).click();
  await expect(page.getByText(/Ключ работает, модель/)).toBeVisible({ timeout: 15_000 });
  const toggle = async (on: boolean) => {
    await page.goto("/settings/ai");
    const sw = page.getByRole("switch", { name: "AI-разбор включён" });
    if ((await sw.getAttribute("aria-checked")) !== String(on)) await sw.click();
    await page.getByRole("button", { name: "Сохранить" }).first().click();
    await expect(page.getByText(/сохранен/i).first()).toBeVisible();
  };

  await toggle(false);
  try {
    await page.goto("/dashboard");
    const menu = page.getByRole("complementary").or(page.locator('[data-sidebar="sidebar"]')).first();
    await expect(page.getByRole("link", { name: "Контрагенты" }).first()).toBeVisible();
    await expect(menu.getByRole("link", { name: "Помощник" })).toHaveCount(0);
    await page.keyboard.press("Control+k");
    await page.getByRole("dialog").getByPlaceholder(/Клиент, сделка/).fill("Помощник");
    await expect(page.getByRole("dialog").getByRole("option", { name: "Помощник" })).toHaveCount(0);
    await page.keyboard.press("Escape");

    await page.goto("/inbox");
    await expect(page.getByText("AI не подключён")).toHaveCount(0);
    await page.getByRole("textbox", { name: "Добавить во входящие" }).fill("Звонил клиент без AI, просил перезвонить");
    await page.getByRole("textbox", { name: "Добавить во входящие" }).press("Control+Enter");
    await expect(page.getByText("Звонил клиент без AI").first()).toBeVisible();

    await page.goto("/clients");
    await page.getByRole("button", { name: "Контрагент", exact: true }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Название", { exact: true }).fill(`ООО Без AI ${Date.now() % 100_000}`);
    await d.getByRole("button", { name: "Создать" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Без AI");
    await expect(page.getByText("AI-сводка")).toHaveCount(0);
  } finally {
    await toggle(true);
  }
});
