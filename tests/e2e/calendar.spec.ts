import { expect, test } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { login, SHOTS } from "./helpers";

test("calendar: create by clicking an hour, edit, agenda, feed, .ics import", async ({ page, request }) => {
  await login(page);
  await page.goto("/calendar?view=week");
  const today = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone: "Europe/Moscow" }).format(new Date());
  await page.getByRole("button", { name: `Новое событие ${today} в 14:00` }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Начало")).toHaveValue("14:00");
  await expect(dialog.getByLabel("Окончание")).toHaveValue("15:00");
  await dialog.getByLabel("Название").fill("Созвон с поставщиком");
  await dialog.getByLabel("Место или ссылка на звонок").fill("Zoom");
  await dialog.getByRole("button", { name: "Создать" }).click();
  await expect(page.getByTestId("event-Созвон с поставщиком")).toContainText("14:00–15:00");
  await page.screenshot({ path: `${SHOTS}/calendar-week-1440-light.png` });

  await page.getByTestId("event-Созвон с поставщиком").click();
  await page.getByRole("dialog").getByLabel("Окончание").fill("16:30");
  await page.getByRole("dialog").getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByTestId("event-Созвон с поставщиком")).toContainText("14:00–16:30");

  await page.getByRole("radio", { name: "Месяц" }).click();
  await expect(page.getByRole("button", { name: /Созвон с поставщиком/ }).first()).toBeVisible();
  await page.getByRole("radio", { name: "Список" }).click();
  await expect(page.getByTestId("event-Созвон с поставщиком")).toContainText("Zoom");

  // Subscription feed.
  await page.goto("/settings");
  await page.getByRole("button", { name: "Показать ссылку для подписки" }).click();
  const feed = await page.getByLabel("Ссылка на календарь").inputValue();
  const ics = await (await request.get(feed)).text();
  expect(ics).toContain("BEGIN:VCALENDAR");
  expect(ics).toContain("SUMMARY:Созвон с поставщиком");

  // .ics invitation uploaded as a document → «В календарь».
  const day = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10).replace(/-/g, "");
  writeFileSync("test-results/invite.ics", ["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:invite-e2e", `DTSTART:${day}T090000Z`, `DTEND:${day}T100000Z`, "SUMMARY:Дегустация у клиента", "END:VEVENT", "END:VCALENDAR"].join("\r\n"));
  await page.goto("/documents");
  await page.getByTestId("file-input").setInputFiles("test-results/invite.ics");
  await page.getByTestId("doc-invite.ics").click();
  await page.getByRole("button", { name: "В календарь" }).click();
  await expect(page.getByText("Событие добавлено в календарь")).toBeVisible();
  await page.goto("/calendar?view=agenda");
  await expect(page.getByTestId("event-Дегустация у клиента")).toContainText("12:00–13:00");
});
