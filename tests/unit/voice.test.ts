import { describe, expect, it } from "vitest";
import { parseDuration, parseVoice } from "@/lib/voice/rules";

describe("voice commands", () => {
  it("recognises what is asked", () => {
    expect(parseVoice("Поставь задачу позвонить Васильку завтра в 15:00.")).toMatchObject({ intent: "task", rest: "позвонить Васильку завтра в 15:00" });
    expect(parseVoice("Напомни мне отправить договор в пятницу")).toMatchObject({ intent: "task", rest: "отправить договор в пятницу" });
    expect(parseVoice("Запиши консультацию с Ромашкой завтра в 11:00 на полтора часа по налогам")).toMatchObject({ intent: "consultation", durationMin: 90, rest: "с Ромашкой завтра в 11:00 по налогам" });
    expect(parseVoice("Провёл консультацию с Ромашкой, 1 час. Обсудили договор аренды")).toMatchObject({ intent: "consultation_done" });
    expect(parseVoice("Добавь заметку по Ромашке: просят перенести на среду")).toMatchObject({ intent: "note", rest: "по Ромашке: просят перенести на среду" });
    expect(parseVoice("Рюрик, что у меня на сегодня?").intent).toBe("today");
    expect(parseVoice("Что на этой неделе").intent).toBe("week");
    expect(parseVoice("Кто нам должен").intent).toBe("debts");
    expect(parseVoice("Покажи клиента Василёк")).toMatchObject({ intent: "client", rest: "Василёк" });
    expect(parseVoice("Подскажи, когда заканчивается договор аренды")).toMatchObject({ intent: "ask" });
  });
  it("leaves ordinary speech for the inbox", () => {
    expect(parseVoice("Звонил Иван из Ромашки, просит перезвонить на следующей неделе").intent).toBe("unknown");
    expect(parseVoice("Отличная погода").intent).toBe("unknown");
  });
  it("reads durations", () => {
    expect(parseDuration("консультация на 2 часа").minutes).toBe(120);
    expect(parseDuration("длилась 45 минут").minutes).toBe(45);
    expect(parseDuration("на 1 час 30 минут").minutes).toBe(90);
    expect(parseDuration("в 11 часов").minutes).toBeNull();
  });
});

import { stripMention } from "@/lib/ru-names";

describe("topic without the client's name", () => {
  it("drops the mention and its preposition", () => {
    expect(stripMention("с Ромашкой по налогам", "ООО Ромашка")).toBe("по налогам");
    expect(stripMention("с Ромашкой, обсудили договор аренды", "ООО Ромашка")).toBe("обсудили договор аренды");
    expect(stripMention("по Ромашке: просят перенести на среду", "Ромашка")).toBe("просят перенести на среду");
  });
});

describe("голосовые команды: рассказ — не команда", () => {
  it.each([
    "звонил Иван из Ромашки, спрашивал кто должен подписать акт",
    "Ромашка просит счёт на этой неделе",
    "что-то сегодня клиент из Веги просит перенести оплату",
    "что у нас с договором по Ромашке надо срочно отправить им новую редакцию",
  ])("«%s» уходит во «Входящие»", (phrase) => {
    expect(parseVoice(phrase).intent).toBe("unknown");
  });
  it.each([
    ["что у меня сегодня", "today"], ["какие дела на сегодня?", "today"], ["покажи план на неделю", "week"],
    ["кто нам должен?", "debts"], ["кто мне написал", "chats"], ["покажи карточку клиента Ромашка", "client"],
  ])("«%s» → %s", (phrase, intent) => {
    expect(parseVoice(phrase).intent).toBe(intent);
  });
});
