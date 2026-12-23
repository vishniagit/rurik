import { expect, test } from "@playwright/test";
import { login, SHOTS } from "./helpers";

test("phone layout: bottom nav, no horizontal scroll, «Ещё» sheet", async ({ page }) => {
  await login(page);
  const bottom = page.getByRole("navigation", { name: "Основные разделы" });
  await expect(bottom).toBeVisible();
  await expect(bottom.getByRole("link")).toHaveCount(4);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `${SHOTS}/inbox-390-light.png` });

  await bottom.getByRole("link", { name: "Контрагенты" }).click();
  await expect(page).toHaveURL(/\/clients/);
  await bottom.getByRole("button", { name: "Ещё" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Документы" }).click();
  await expect(page).toHaveURL(/\/documents/);

  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/inbox");
  await page.screenshot({ path: `${SHOTS}/inbox-390-dark.png` });
});
