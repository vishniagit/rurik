import { describe, expect, it } from "vitest";
import { parseTaskText } from "@/lib/ru-date";

const now = new Date("2026-11-30T09:00:00+03:00"); // Monday

describe("Russian task phrases", () => {
  it("understands relative days and times", () => {
    expect(parseTaskText("позвонить Ромашке завтра в 15:30", now)).toEqual({ title: "Позвонить Ромашке", date: "2026-12-01", time: "15:30" });
    expect(parseTaskText("сегодня отправить счёт", now)).toEqual({ title: "Отправить счёт", date: "2026-11-30", time: null });
    expect(parseTaskText("через 3 дня проверить оплату", now)).toMatchObject({ date: "2026-12-03", title: "Проверить оплату" });
    expect(parseTaskText("через неделю созвон", now)).toMatchObject({ date: "2026-12-07" });
  });
  it("understands weekdays and calendar dates", () => {
    expect(parseTaskText("встреча в пятницу в 11 часов", now)).toEqual({ title: "Встреча", date: "2026-12-04", time: "11:00" });
    expect(parseTaskText("подписать акт до понедельника", now).date).toBe("2026-12-07");
    expect(parseTaskText("подписать акт во вторник", now).date).toBe("2026-12-01");
    expect(parseTaskText("отгрузка 05.12", now)).toMatchObject({ date: "2026-12-05", title: "Отгрузка" });
    expect(parseTaskText("продлить договор 15 января", now)).toMatchObject({ date: "2027-01-15", title: "Продлить договор" });
    expect(parseTaskText("созвон в 18.00", now)).toEqual({ title: "Созвон", date: "2026-11-30", time: "18:00" });
  });
  it("keeps both the date and the time, and understands «дня/вечера» and years", () => {
    expect(parseTaskText("отгрузка 05.12 в 15:00", now)).toEqual({ title: "Отгрузка", date: "2026-12-05", time: "15:00" });
    expect(parseTaskText("созвон 15.12 в 11.30", now)).toEqual({ title: "Созвон", date: "2026-12-15", time: "11:30" });
    expect(parseTaskText("встреча в 3 часа дня", now)).toMatchObject({ title: "Встреча", time: "15:00" });
    expect(parseTaskText("позвонить в 7 вечера", now)).toMatchObject({ time: "19:00" });
    expect(parseTaskText("продлить до 15 января 2028", now)).toEqual({ title: "Продлить", date: "2028-01-15", time: null });
  });
  it("does not read quantities and versions as dates", () => {
    for (const t of ["пункт 3.14 договора", "доставить 1.25 тонны", "обновить до версии 2.0", "отгрузить 1.5 тонны", "заказать 12 в коробке"]) {
      expect(parseTaskText(t, now), t).toMatchObject({ date: null, time: null });
    }
  });
  it("leaves plain titles alone", () => {
    expect(parseTaskText("Подготовить КП на 200 кг", now)).toEqual({ title: "Подготовить КП на 200 кг", date: null, time: null });
    expect(parseTaskText("счёт 40.13 не существует", now).date).toBeNull();
  });
});
