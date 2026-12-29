import { LEADER_FOCUS } from "../../src/app/m/mode";
import { expect, test } from "@playwright/test";
import { login, logout } from "./helpers";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

/** Opens the «+» sheet and picks what to add. */
async function add(page: import("@playwright/test").Page, kind: "Задача" | "Встреча" | "Заметка") {
  if (LEADER_FOCUS) {
    expect(kind).toBe("Задача");
    await page.getByRole("button", { name: "Новая задача" }).click();
    return page.getByRole("dialog", { name: "Новая задача" });
  }
  await page.getByRole("button", { name: /^Добавить: задачу/ }).click();
  const sheet = page.getByRole("dialog", { name: "Добавить" });
  await sheet.getByRole("button", { name: kind, exact: true }).click();
  return sheet;
}

test("leader app: tasks from a phrase, delegation, done and moved; meetings; notes on a client; admins only", async ({ page }) => {
  test.setTimeout(180_000);
  // A colleague to delegate to (new users are managers).
  const email = `leader-mate-${Date.now()}@ryurik.local`;
  await login(page);
  await page.goto("/settings/users");
  await page.getByRole("button", { name: "Добавить" }).click();
  await page.getByLabel("Имя").fill("Пётр Поручений");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Создать" }).click();
  const password = (await page.getByTestId("secret-password").textContent())!.trim();
  await page.getByRole("button", { name: "Готово" }).click();
  // And a client for the card.
  await page.goto("/clients");
  await page.getByRole("button", { name: "Контрагент", exact: true }).click();
  const cd = page.getByRole("dialog");
  await cd.getByLabel("Название", { exact: true }).fill("ООО Руководящая Линия");
  await cd.getByRole("button", { name: "Создать" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "ООО Руководящая Линия" })).toBeVisible();

  // «Сегодня» greets and shows the day; the menu of the main app leads here.
  await page.goto("/m");
  if (LEADER_FOCUS) {
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Мой день");
    await expect(page.getByRole("navigation", { name: "Разделы" }).getByRole("link")).toHaveText(["Мой день", "Задачи"]);
  } else {
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Админ");
    await expect(page.getByRole("region", { name: "Главное" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Разделы" }).getByRole("link", { name: "Сегодня" })).toHaveAttribute("aria-current", "page");
  }
  // A task from a phrase: the date and time come out of the text.
  let sheet = await add(page, "Задача");
  await sheet.getByLabel("Что сделать").fill("Позвонить в налоговую завтра в 15:00");
  await sheet.getByRole("button", { name: "Создать задачу" }).click();
  await expect(sheet).toBeHidden();
  await page.getByRole("navigation", { name: "Разделы" }).getByRole("link", { name: "Задачи" }).click();
  const tomorrow = page.getByRole("region", { name: "Завтра" });
  await expect(tomorrow.getByTestId("m-task-Позвонить в налоговую")).toContainText("завтра 15:00");

  // Move it: the title opens the sheet.
  await tomorrow.getByRole("button", { name: "Позвонить в налоговую", exact: true }).click();
  await page.getByRole("dialog", { name: "Позвонить в налоговую" }).getByRole("button", { name: "Сегодня", exact: true }).click();
  await expect(page.getByText("Перенесено: сегодня")).toBeVisible();
  // Moving preserves the time. After 15:00 Moscow this task belongs under overdue.
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date());
  const bucket = Date.now() > Date.parse(day + "T15:00:00+03:00") ? "Просрочено" : "Сегодня";
  await expect(page.getByRole("region", { name: bucket }).getByTestId("m-task-Позвонить в налоговую")).toContainText("сегодня 15:00");

  // Done with the circle; «Вернуть» brings it back.
  await page.getByRole("button", { name: "Выполнить: Позвонить в налоговую" }).click();
  await expect(page.getByText("Задача выполнена")).toBeVisible();
  await expect(page.getByTestId("m-task-Позвонить в налоговую")).toHaveCount(0);
  await page.getByRole("button", { name: "Вернуть" }).click();
  await expect(page.getByTestId("m-task-Позвонить в налоговую")).toBeVisible({ timeout: 15_000 });

  // Delegate: assigned to a colleague with a client, it shows under «Я поручил» with who and for whom.
  sheet = await add(page, "Задача");
  await sheet.getByLabel("Что сделать").fill("Подготовить сверку для руководителя");
  await sheet.getByRole("button", { name: "Сегодня", exact: true }).click();
  await sheet.getByLabel("Кому").selectOption({ label: "Пётр Поручений" });
  await sheet.getByLabel("Клиент (необязательно)").selectOption({ label: "ООО Руководящая Линия" });
  await sheet.getByRole("button", { name: "Создать задачу" }).click();
  await expect(page.getByText("Поручение отправлено")).toBeVisible();
  await page.getByRole("link", { name: "Я поручил" }).click();
  await expect(page).toHaveURL(/seg=delegated/);
  // Grouped by person: the colleague's name heads the group, the row shows the client.
  const delegated = page.getByRole("region", { name: "Пётр Поручений" }).getByTestId("m-task-Подготовить сверку для руководителя");
  await expect(delegated).toContainText("ООО Руководящая Линия");
  await expect(delegated).toContainText("сегодня");
  // Not among my own.
  await page.getByRole("link", { name: "Мои", exact: true }).click();
  await expect(page.getByTestId("m-task-Позвонить в налоговую")).toBeVisible();
  await expect(page.getByTestId("m-task-Подготовить сверку для руководителя")).toHaveCount(0);

  if (LEADER_FOCUS) {
    for (const route of ["calendar", "clients", "clients/00000000-0000-4000-8000-000000000000", "documents"]) {
      await page.goto("/m/"+route);
      await expect(page).toHaveURL(/\/m$/);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Мой день");
    }
  } else {
    // A meeting today shows in the calendar's day list.
    await page.getByRole("navigation", { name: "Разделы" }).getByRole("link", { name: "Календарь" }).click();
    sheet = await add(page, "Встреча");
    await sheet.getByLabel("Название").fill("Планёрка руководителя");
    await sheet.getByLabel("Начало").fill("09:00");
    await sheet.getByLabel("Конец").fill("09:30");
    await sheet.getByRole("button", { name: "Добавить встречу" }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByTestId("m-event-Планёрка руководителя")).toContainText("09:00");
    await expect(page.getByTestId("m-event-Планёрка руководителя")).toContainText("до 09:30");

    // Clients: search, open the card; «+» on the card already knows the client.
    await page.getByRole("navigation", { name: "Разделы" }).getByRole("link", { name: "Клиенты" }).click();
    await page.getByLabel("Поиск клиентов").fill("Руководящая");
    await page.getByLabel("Поиск клиентов").press("Enter");
    await expect(page).toHaveURL(/q=/);
    await page.getByRole("link", { name: "ООО Руководящая Линия" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "ООО Руководящая Линия" })).toBeVisible();
    const now = page.getByRole("region", { name: "Сейчас" });
    await expect(now).toContainText("Подготовить сверку для руководителя");
    sheet = await add(page, "Заметка");
    await expect(sheet.getByLabel("Клиент")).toHaveValue(/[0-9a-f-]{36}/);
    await sheet.getByLabel("Заметка").fill("Руководитель: продлить договор на год");
    await sheet.getByRole("button", { name: "Сохранить заметку" }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole("region", { name: "Заметки" })).toContainText("Руководитель: продлить договор на год");
    await expect(page.getByRole("region", { name: "Сейчас" })).toContainText("Руководитель: продлить договор на год");
    // An unknown client is a real 404.
    const res = await page.goto("/m/clients/00000000-0000-4000-8000-000000000000");
    expect(res?.status()).toBe(404);
  }
  // Not an administrator → the usual Рюрик.
  await logout(page);
  await login(page, email, password);
  await page.goto("/m");
  await expect(page).toHaveURL(/\/dashboard/);
});

test("the CRM user menu and old director links are closed even for administrators", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await login(page);
  await page.getByRole("button", { name: /Админ Тестов/ }).first().click();
  await expect(page.getByRole("menuitem", { name: "Профиль" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Приложение руководителя" })).toHaveCount(0);
  for (const path of ["/m", "/m/tasks", "/settings/leader"]) {
    expect((await page.request.get(path, { maxRedirects: 0 })).status()).toBe(404);
  }
});

test("leader app: personal tasks are seen by nobody else (not even another admin); importance orders the day; voice fills the field", async ({ page }) => {
  test.setTimeout(240_000);
  // Another administrator and a client.
  const email = `second-admin-${Date.now()}@ryurik.local`;
  await login(page);
  await page.goto("/settings/users");
  await page.getByRole("button", { name: "Добавить" }).click();
  await page.getByLabel("Имя").fill("Второй Администратор");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Создать" }).click();
  const password = (await page.getByTestId("secret-password").textContent())!.trim();
  await page.getByRole("button", { name: "Готово" }).click();
  await page.getByRole("button", { name: "Действия: Второй Администратор" }).click();
  await page.getByRole("menuitemradio", { name: "Администратор" }).click();
  await expect(page.getByTestId(`user-row-${email}`)).toContainText("Администратор");
  await page.goto("/clients");
  await page.getByRole("button", { name: "Контрагент", exact: true }).click();
  const cd = page.getByRole("dialog");
  await cd.getByLabel("Название", { exact: true }).fill("ООО Тайная Линия");
  await cd.getByRole("button", { name: "Создать" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "ООО Тайная Линия" })).toBeVisible();
  const clientUrl = page.url();

  // A personal, important task about the client; and two ordinary ones of different importance.
  await page.goto("/m/tasks");
  let sheet = await add(page, "Задача");
  await sheet.getByLabel("Что сделать").fill("Личное: обсудить скидку с владельцем");
  await sheet.getByRole("button", { name: "Сегодня", exact: true }).click();
  await sheet.getByRole("group", { name: "Важность" }).getByRole("button", { name: "Важно" }).click();
  await sheet.getByText("Личная", { exact: true }).click();
  await expect(sheet.getByLabel("Кому")).toHaveCount(0);
  await sheet.getByLabel("Клиент (необязательно)").selectOption({ label: "ООО Тайная Линия" });
  await sheet.getByRole("button", { name: "Создать задачу" }).click();
  await expect(page.getByText("Личная задача создана")).toBeVisible();
  for (const [title, imp] of [["Сделать потом", "Потом"], ["Сделать важное", "Важно"]] as const) {
    sheet = await add(page, "Задача");
    await sheet.getByLabel("Что сделать").fill(title);
    await sheet.getByRole("button", { name: "Сегодня", exact: true }).click();
    await sheet.getByRole("group", { name: "Важность" }).getByRole("button", { name: imp }).click();
    await sheet.getByRole("button", { name: "Создать задачу" }).click();
    await expect(sheet).toBeHidden();
  }
  // Within the day: важное above «потом».
  const todayRows = page.getByRole("region", { name: "Сегодня" }).locator("[data-testid^=m-task-]");
  await expect(todayRows.filter({ hasText: "Сделать потом" })).toBeVisible();
  const order = await todayRows.evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
  expect(order.indexOf("m-task-Сделать важное")).toBeLessThan(order.indexOf("m-task-Сделать потом"));
  expect(order.indexOf("m-task-Личное: обсудить скидку с владельцем")).toBeLessThan(order.indexOf("m-task-Сделать потом"));
  await expect(page.getByTestId("m-task-Личное: обсудить скидку с владельцем")).toContainText("Личная");

  // An existing task of mine becomes personal from its sheet.
  await page.getByRole("button", { name: "Сделать потом", exact: true }).click();
  await page.getByRole("dialog", { name: "Сделать потом" }).getByText("Личная", { exact: true }).click();
  await expect(page.getByText("Теперь задача личная")).toBeVisible();
  await page.getByRole("link", { name: "Личные" }).click();
  await expect(page.getByTestId("m-task-Сделать потом")).toBeVisible();
  await expect(page.getByTestId("m-task-Личное: обсудить скидку с владельцем")).toBeVisible();
  await expect(page.getByTestId("m-task-Сделать важное")).toHaveCount(0);

  // The leader still sees it in the main Рюрик, marked.
  await page.goto(clientUrl);
  await page.getByRole("tab", { name: /Задачи/ }).click();
  await expect(page.getByRole("tabpanel")).toContainText("Личное: обсудить скидку с владельцем");
  await expect(page.getByRole("tabpanel")).toContainText("Личная");

  // Voice: the recording is recognised on the server and lands in the field.
  await page.goto("/m");
  sheet = await add(page, "Задача");
  await sheet.getByTestId("m-voice-file").setInputFiles("tests/e2e/fixtures/voice-bank.ogg");
  await expect(sheet.getByLabel("Что сделать")).toHaveValue(/банк/i, { timeout: 60_000 });
  await sheet.getByRole("button", { name: "Закрыть" }).click();

  // Another administrator: nowhere — not in lists, the client card, its feed, the calendar, search or the leader app.
  await logout(page);
  await login(page, email, password);
  // The ordinary task is there for the team — so the lists below are not simply empty.
  await page.goto("/m/tasks?seg=team");
  await expect(page.getByTestId("m-task-Сделать важное")).toBeVisible();
  for (const url of ["/tasks?view=all", "/m/tasks?seg=team", "/calendar?view=agenda", "/m", clientUrl]) {
    await page.goto(url);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("body")).not.toContainText("обсудить скидку");
    await expect(page.locator("body")).not.toContainText("Сделать потом");
  }
  await page.getByRole("tab", { name: /Задачи/ }).click();
  await expect(page.getByRole("tabpanel")).not.toContainText("обсудить скидку");
  await page.getByRole("tab", { name: /Лента/ }).click();
  await expect(page.getByRole("tabpanel")).not.toContainText("обсудить скидку");
});
