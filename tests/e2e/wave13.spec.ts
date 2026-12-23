import { expect, test, type Page } from "@playwright/test";
import { login, logout } from "./helpers";
import { botAndLink, message, press, push, sent } from "./tg-helpers";

/** A new manager; returns the one-time password shown to the admin. */
async function addUser(page: Page, name: string) {
  const email = `${name.split(" ")[0].toLowerCase().replace(/[^a-z]/g, "") || "u"}-${Date.now()}@ryurik.local`;
  await page.goto("/settings/users");
  await page.getByRole("button", { name: "Добавить" }).click();
  await page.getByLabel("Имя").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Создать" }).click();
  const password = (await page.getByTestId("secret-password").textContent())!.trim();
  await page.getByRole("button", { name: "Готово" }).click();
  return { email, password };
}
const msk = (days = 0) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date(Date.now() + days * 86_400_000));

test("delegated task: needs a deadline, «Принял», postponed with a reason, result → returned → accepted, result in the client feed", async ({ page }) => {
  test.setTimeout(240_000);
  const title = `Подготовить акт сверки ${Date.now() % 10000}`;
  await login(page);
  const irina = await addUser(page, "Ирина Исполнительная");
  await page.goto("/clients");
  await page.getByRole("button", { name: "Контрагент", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Название", { exact: true }).fill("ООО Итоговая Сверка");
  await page.getByRole("dialog").getByRole("button", { name: "Создать" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "ООО Итоговая Сверка" })).toBeVisible();
  const clientUrl = page.url();

  // Delegated from the client card: without a deadline it is refused.
  await page.getByRole("button", { name: "Задача", exact: true }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("Что сделать").fill(title);
  await dialog.getByLabel("Исполнитель").click();
  await page.getByRole("option", { name: "Ирина Исполнительная" }).click();
  await dialog.getByRole("button", { name: "Создать" }).click();
  await expect(dialog.getByText("У поручения должен быть срок")).toBeVisible();
  await dialog.getByLabel("Срок").fill(msk(1));
  await dialog.getByRole("button", { name: "Создать" }).click();
  await expect(dialog).toBeHidden();

  // The assignee: «Не принята» until «Принял».
  await logout(page);
  await login(page, irina.email, irina.password);
  await page.goto("/tasks?view=upcoming");
  const item = page.getByTestId(`task-${title}`);
  await expect(item).toContainText("Не принята");
  await item.getByRole("button", { name: "Принял" }).click();
  await expect(page.getByText("Отмечено: задача у вас в работе")).toBeVisible();
  await expect(item).not.toContainText("Не принята");

  // A later deadline from the assignee asks why.
  await item.getByRole("button", { name: title, exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Изменить задачу" });
  await dialog.getByLabel("Срок").fill(msk(2));
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  const ask = page.getByRole("dialog", { name: "Почему переносите срок?" });
  await ask.getByLabel("Причина").fill("Клиент пришлёт выписку только послезавтра");
  await ask.getByRole("button", { name: "Перенести" }).click();
  await expect(page.getByText("Задача сохранена")).toBeVisible();
  await expect(item).toContainText("Перенесена 1 раз");

  // Done → what was done → on review.
  await page.getByRole("checkbox", { name: `Выполнить: ${title}` }).click();
  let result = page.getByRole("dialog", { name: "Что сделано?" });
  await result.getByLabel("Итог").fill("Акт сверки отправлен клиенту");
  await result.getByRole("button", { name: "Отправить на проверку" }).click();
  await expect(page.getByText("Отправлено на проверку: Админ Тестов")).toBeVisible();
  await page.goto("/tasks?view=review");
  await expect(item).toContainText("На проверке");
  await expect(item).toContainText("Итог: Акт сверки отправлен клиенту");

  // Whoever set it returns it with what to fix.
  await logout(page);
  await login(page);
  await page.goto("/tasks?view=review");
  await expect(page.getByRole("button", { name: /На проверке/ })).toContainText("1");
  await expect(item).toContainText("Перенесена 1 раз");
  await item.getByRole("button", { name: "Вернуть на доработку" }).click();
  const back = page.getByRole("dialog", { name: "Вернуть на доработку" });
  await back.getByLabel("Что доделать").fill("Приложите подписанный скан");
  await back.getByRole("button", { name: "Вернуть" }).click();
  await expect(page.getByText("Возвращено на доработку")).toBeVisible();

  // The assignee sees why and finishes again.
  await logout(page);
  await login(page, irina.email, irina.password);
  await page.goto("/tasks?view=upcoming");
  await expect(item).toContainText("Возвращена: Приложите подписанный скан");
  await page.getByRole("checkbox", { name: `Выполнить: ${title}` }).click();
  result = page.getByRole("dialog", { name: "Что сделано?" });
  await result.getByLabel("Итог").fill("Скан приложен, клиент подтвердил");
  await result.getByRole("button", { name: "Отправить на проверку" }).click();
  await expect(page.getByText("Отправлено на проверку: Админ Тестов")).toBeVisible();
  // Taking it back from review is possible only for the assignee — and the leader app shows it for review.

  // The leader accepts it in the leader app; the result lands in the client's feed.
  await logout(page);
  await login(page);
  await page.goto("/m");
  await expect(page.getByRole("region", { name: "Главное" })).toContainText("Проверить выполненные поручения: 1");
  await page.goto("/m/tasks?seg=delegated");
  const review = page.getByRole("region", { name: "На проверке" });
  await review.getByRole("button", { name: `Проверить: ${title}` }).click();
  const sheet = page.getByRole("dialog", { name: title });
  await expect(sheet).toContainText("Итог: Скан приложен, клиент подтвердил");
  await sheet.getByRole("button", { name: "Принять" }).click();
  await expect(page.getByText("Принято", { exact: true })).toBeVisible();
  await expect(review).toHaveCount(0);
  await page.goto(clientUrl);
  await page.getByRole("tab", { name: /Лента/ }).click();
  await expect(page.getByRole("tabpanel")).toContainText(`${title} — Скан приложен, клиент подтвердил`);
});

test("delegated task in Telegram: «Принял», «Завтра» asks the reason, «Выполнено» asks the result; accepted on the site", async ({ page, request }) => {
  test.setTimeout(240_000);
  const title = `Отправить КП ${Date.now() % 10000}`;
  await login(page);
  await botAndLink(page, request);
  const sergey = await addUser(page, "Сергей Поручитель");

  // A colleague delegates a task due today to the admin, whose Telegram is linked.
  await logout(page);
  await login(page, sergey.email, sergey.password);
  await page.goto("/tasks?new=1");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Что сделать").fill(title);
  await dialog.getByLabel("Срок").fill(msk(0));
  await dialog.getByLabel("Исполнитель").click();
  await page.getByRole("option", { name: "Админ Тестов" }).click();
  await dialog.getByRole("button", { name: "Создать" }).click();
  await expect(dialog).toBeHidden();

  // The notice has «Принял» and «Выполнено».
  let notice: Awaited<ReturnType<typeof sent>>[number] | undefined;
  await expect.poll(async () => (notice = (await sent(request)).find((m) => m.method === "sendMessage" && m.text?.includes(title) && m.text.includes("поручил"))) ? 1 : 0, { timeout: 20_000 }).toBe(1);
  const buttons = notice!.reply_markup!.inline_keyboard!.flat();
  const ack = buttons.find((b) => b.text.includes("Принял"))!.callback_data!;
  const id = ack.split(":")[1];
  await press(request, ack);
  await expect.poll(async () => (await sent(request)).some((m) => m.method === "answerCallbackQuery" && m.text === "👍 Принято в работу"), { timeout: 15_000 }).toBe(true);

  // «Завтра»: the bot asks why, the reply moves it.
  const before = (await sent(request)).length;
  await press(request, `tt:${id}`);
  let prompt: Awaited<ReturnType<typeof sent>>[number] | undefined;
  await expect.poll(async () => (prompt = (await sent(request)).slice(before).find((m) => m.text?.startsWith("Почему переносите"))) ? 1 : 0, { timeout: 15_000 }).toBe(1);
  await push(request, message({ text: "Жду реквизиты от клиента", reply_to_message: { message_id: prompt!.message_id, date: 0, chat: { id: 555001, type: "private" }, text: prompt!.text } }));
  await expect.poll(async () => (await sent(request)).some((m) => m.text?.startsWith("📅 Перенесено на завтра") && m.text.includes(title)), { timeout: 15_000 }).toBe(true);

  // «Выполнено»: the bot asks what was done; the reply sends it for review.
  const before2 = (await sent(request)).length;
  await press(request, `td:${id}`);
  await expect.poll(async () => (prompt = (await sent(request)).slice(before2).find((m) => m.text?.startsWith("Что сделано по задаче"))) ? 1 : 0, { timeout: 15_000 }).toBe(1);
  await push(request, message({ text: "КП отправлено, клиент изучает", reply_to_message: { message_id: prompt!.message_id, date: 0, chat: { id: 555001, type: "private" }, text: prompt!.text } }));
  await expect.poll(async () => (await sent(request)).some((m) => m.text === "✅ Отправлено на проверку: Сергей Поручитель"), { timeout: 15_000 }).toBe(true);

  // Whoever set it sees the reason and the result and accepts.
  await page.goto("/tasks?view=review");
  const item = page.getByTestId(`task-${title}`);
  await expect(item).toContainText("Итог: КП отправлено, клиент изучает");
  await expect(item).toContainText("Перенесена 1 раз");
  await item.getByRole("button", { name: "Принять" }).click();
  await expect(page.getByText("Принято", { exact: true })).toBeVisible();
  await expect(item).toHaveCount(0);
});
