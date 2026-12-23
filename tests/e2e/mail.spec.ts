import { expect, test } from "@playwright/test";
import nodemailer from "nodemailer";
import { readFileSync } from "node:fs";
import { login, SHOTS } from "./helpers";

const MAILBOX = "sales@ryurik.test";

async function deliver(subject: string, text: string, from = "Иван Ромашкин <ivan@romashka-test.ru>") {
  const t = nodemailer.createTransport({ host: "127.0.0.1", port: 3025, secure: false, ignoreTLS: true });
  await t.sendMail({
    from, to: MAILBOX, subject, text,
    html: `<p>${text}</p><p><img src="https://tracker.example.com/pixel.gif"></p><script>alert(1)</script>`,
    attachments: [{ filename: "dogovor.pdf", content: readFileSync("tests/fixtures/dogovor.pdf") }],
  });
}

test("mail: connect mailbox, receive, auto-link to client, attachment to documents, reply", async ({ page }) => {
  test.setTimeout(150_000);
  await login(page);

  // Client with a corporate domain → incoming mail links to it.
  await page.goto("/clients");
  await page.getByRole("button", { name: "Контрагент", exact: true }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("Название", { exact: true }).fill("Ромашка Тест");
  await dialog.getByLabel("Почтовые домены клиента").fill("romashka-test.ru");
  await dialog.getByRole("button", { name: "Создать" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Ромашка Тест" })).toBeVisible();

  await deliver("Запрос цены на пармезан", "Добрый день! Пришлите цену на 200 кг.");

  // Connect the GreenMail box.
  await page.goto("/settings/mail");
  await page.getByRole("button", { name: "Подключить ящик" }).first().click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Почтовый сервис" }).click();
  await page.getByRole("option", { name: "Другой сервер" }).click();
  await dialog.getByLabel("Email", { exact: true }).fill(MAILBOX);
  await dialog.getByLabel("Пароль приложения").fill("secret");
  await dialog.getByLabel("IMAP (входящие): сервер").fill("127.0.0.1");
  await dialog.getByLabel("IMAP (входящие): порт").fill("3143");
  await dialog.getByLabel("SMTP (отправка): сервер").fill("127.0.0.1");
  await dialog.getByLabel("SMTP (отправка): порт").fill("3025");
  for (const box of await dialog.getByRole("checkbox", { name: "SSL/TLS" }).all()) await box.click();
  await dialog.getByLabel("Подпись в письмах").fill("С уважением, отдел продаж");
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByTestId(`mail-${MAILBOX}`)).toContainText("Работает", { timeout: 20_000 });

  // Sync picks the message up.
  await expect(async () => {
    await page.goto("/mail");
    await expect(page.getByTestId("thread-Запрос цены на пармезан")).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 60_000 });
  const item = page.getByTestId("thread-Запрос цены на пармезан");
  await expect(item).toContainText("Ромашка Тест");
  await expect(item.getByLabel("Не прочитано")).toBeVisible();
  await item.click();

  await expect(page.getByRole("heading", { name: "Запрос цены на пармезан" })).toBeVisible();
  const body = page.frameLocator('iframe[title="Текст письма"]');
  await expect(body.getByText("Пришлите цену на 200 кг.")).toBeVisible();
  await expect(page.getByText("Картинки из интернета скрыты")).toBeVisible();
  await expect(page.getByRole("link", { name: /dogovor\.pdf/ })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/mail-thread-1440-light.png` });

  // Reply from Рюрик.
  await page.getByRole("button", { name: "Ответить" }).first().click();
  await page.getByLabel("Текст").fill("Цена 2 400 ₽/кг, отгрузка в пятницу.");
  await page.getByRole("button", { name: "Отправить" }).click();
  await expect(page.getByText("Письмо отправлено")).toBeVisible();
  await expect(page.getByRole("button", { name: /Вы \(Админ Тестов\)/ })).toBeVisible();

  // Every incoming email also becomes an item in «Входящие» for triage.
  const threadUrl = page.url();
  await page.goto("/inbox?view=new");
  const inboxItem = page.getByTestId("inbox-Запрос цены на пармезан");
  if (!(await inboxItem.count())) await page.goto("/inbox?view=done");
  await expect(page.getByTestId("inbox-Запрос цены на пармезан")).toBeVisible();
  await page.goto(threadUrl);

  // Client card timeline shows the correspondence; the attachment is in client documents.
  await page.getByRole("article").getByRole("link", { name: "Ромашка Тест", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Ромашка Тест" })).toBeVisible();
  await expect(page.getByText(/Входящее письмо: Запрос цены на пармезан/)).toBeVisible();
  await expect(page.getByRole("tabpanel", { name: "Лента" }).getByText(/Исходящее письмо: Re: Запрос цены на пармезан/)).toBeVisible();
  await page.getByRole("tab", { name: /Документы/ }).click();
  await expect(page.getByRole("tabpanel", { name: /Документы/ }).getByText("dogovor.pdf")).toBeVisible();

  // Compose from the client card with a template: placeholders are filled.
  await page.getByRole("tab", { name: /Почта/ }).click();
  await page.getByRole("button", { name: "Написать" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Шаблон" }).click();
  await page.getByRole("menuitem", { name: "Счёт на оплату" }).click();
  await expect(page.getByRole("dialog").getByLabel("Тема")).toHaveValue("Счёт на оплату");
  await expect(page.getByRole("dialog").getByLabel("Текст")).toHaveValue(/для Ромашка Тест/);
});

test("personal mailbox is private: a manager can't see it in lists, by direct link or in Входящие", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await login(page);
  // Make the GreenMail box personal to the admin.
  await page.goto("/settings/mail");
  await page.getByRole("button", { name: `Действия: ${MAILBOX}` }).click();
  await page.getByRole("menuitem", { name: "Изменить" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Чей ящик" }).click();
  await page.getByRole("option", { name: /Личный: Админ Тестов/ }).click();
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByTestId(`mail-${MAILBOX}`)).toContainText("личный: Админ Тестов", { timeout: 20_000 });
  await page.goto("/mail?box=all");
  await page.getByTestId("thread-Запрос цены на пармезан").click();
  await expect(page).toHaveURL(/\/mail\/[0-9a-f-]{36}/);
  const threadUrl = page.url();

  // Create a manager and look as them.
  const email = `mgr-mail-${Date.now()}@ryurik.local`;
  await page.goto("/settings/users");
  await page.getByRole("button", { name: "Добавить" }).click();
  await page.getByLabel("Имя").fill("Менеджер Почты");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Создать" }).click();
  const password = (await page.getByTestId("secret-password").textContent())!.trim();
  const ctx = await browser.newContext({ locale: "ru-RU" });
  const m = await ctx.newPage();
  await login(m, email, password);
  await m.goto("/mail?box=all");
  await expect(m.getByTestId("thread-Запрос цены на пармезан")).toHaveCount(0);
  await m.goto(threadUrl);
  await expect(m.getByRole("heading", { name: "Не найдено" })).toBeVisible();
  await expect(m.getByText("Пришлите цену на 200 кг.")).toHaveCount(0);
  await m.goto("/inbox?view=done");
  await expect(m.getByTestId("inbox-Запрос цены на пармезан")).toHaveCount(0);
  await m.goto("/inbox");
  await expect(m.getByTestId("inbox-Запрос цены на пармезан")).toHaveCount(0);
  await ctx.close();
});
