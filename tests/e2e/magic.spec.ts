import { LEADER_FOCUS } from "../../src/app/m/mode";
import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test.use({ viewport: { width: 360, height: 800 }, hasTouch: true });
test.skip(LEADER_FOCUS, "Расширенные разделы руководителя временно отключены");

test("Magic Plus drafts require confirmation, support edits and flag calendar conflicts", async ({ page }) => {
  await login(page);
  await page.goto("/m");
  await page.getByRole("button", { name: /^Добавить: задачу/ }).click();
  const dlg = page.getByRole("dialog", { name: "Добавить" });
  const text = dlg.getByLabel("Magic Plus");
  const name = `Проверить предложение ${Date.now()}`;
  await text.fill("Мне завтра до 14:00 подготовить КП, а на понедельник в 16:00 назначить совещание");
  await dlg.getByText("Разобрать", { exact: true }).click();
  await expect(dlg.locator("fieldset")).toHaveCount(2);
  await expect(dlg.getByLabel("Время, МСК").first()).toHaveValue("14:00");
  await expect(dlg.getByLabel("Тип действия").last()).toHaveValue("event");
  await dlg.getByLabel("Название действия").first().fill(name);
  expect(
    await dlg.evaluate((el) =>
      [el, ...el.querySelectorAll("fieldset,.dm-sheet-body")].every((x) => x.scrollWidth <= x.clientWidth + 1),
    ),
  ).toBe(true);
  await dlg.getByText("Подтвердить · 2").click();
  const override = dlg.getByText("Всё равно сохранить");
  await expect(override.or(page.getByText("Сохранено действий: 2"))).toBeVisible();
  if (await override.isVisible()) await override.click();
  await expect(dlg).toBeHidden();
  await page.goto("/m/tasks");
  await expect(page.getByText(name, { exact: true })).toHaveCount(1);
  await page.goto("/m?add=magic");
  await text.fill("На понедельник в 16:00 назначить совещание");
  await dlg.getByText("Разобрать", { exact: true }).click();
  await dlg.getByText("Подтвердить · 1").click();
  await expect(override).toBeVisible();
  await dlg.getByRole("button", { name: "Закрыть" }).click();
  await expect(dlg).toBeHidden();
});
