import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("Холодный лид переходит между группами с сохранением карточки и только явно берётся в работу", async ({ page }) => {
  await login(page);
  const name = "Группа " + Date.now();
  await page.goto("/clients?status=cold");
  await page.getByRole("button", { name: "Холодный лид", exact: true }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Название", { exact: true }).fill(name);
  await form.getByRole("button", { name: "Создать" }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  const card = page.url();
  for (const destination of ["internal", "external"]) {
    await page.goto("/clients?status=cold&q=" + encodeURIComponent(name));
    await page.getByRole("checkbox", { name: "Выбрать " + name, exact: true }).check();
    await page.getByRole("combobox", { name: "Новая группа" }).selectOption(destination);
    const activate = page.getByRole("checkbox", { name: "Взять в работу" });
    await expect(activate).not.toBeChecked();
    if (destination === "external") await activate.check();
    await page.getByRole("button", { name: "Применить", exact: true }).click();
    await expect(page.getByText("Обновлено карточек — 1").first()).toBeVisible();
    if (destination === "internal") await expect(page.getByRole("row").filter({hasText:name})).toContainText("Внутренние");
    else await expect(page.getByRole("checkbox", { name: "Выбрать " + name })).toHaveCount(0);
  }
  await page.goto("/clients?segment=external&q=" + encodeURIComponent(name));
  await expect(page.getByRole("link", {name:"Входящие", exact:true}).filter({visible:true}).last()).toHaveAttribute("href", "/documents/register?segment=external&view=inbox");
  await page.getByRole("link", { name, exact:true }).click();
  await expect(page).toHaveURL(card);
  await expect(page.getByText("Потенциальный", {exact:true}).first()).toBeVisible();
});
