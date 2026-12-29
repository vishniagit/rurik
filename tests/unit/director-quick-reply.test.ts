import { expect, it } from "vitest";
import { quickReply } from "@/lib/director/quick-reply";
import type { Context, Entry, Project } from "@/lib/director/types";

const now = new Date("2026-12-31T21:05:00Z");
const own: Project = {
  id: "own", name: "Поставка", createdBy: "me", members: {}, archived: false,
  aliases: [], clientId: null, dealId: null, goal: "Внутренние данные",
};
const hidden = { ...own, id: "hidden", name: "Чужой", createdBy: "other" };
const shared: Project = { ...hidden, id: "shared", name: "Встреча", members: { me: "read" } };
const archive = { ...own, id: "archive", name: "Закрытый", archived: true };
const ctx: Context = {
  me: "me", projectId: null, topic: shared.id, people: [], records: [], tasks: [],
  projects: [own, hidden, shared, archive],
};

it.each([
  ["  РЮРИК,   привет! ", "Здравствуйте"],
  ["Добрый день, Рюрик.", "Здравствуйте"],
  ["Спасибо большое!", "Пожалуйста"],
  ["Ты на связи?", "Сообщение получил"],
  ["Проверка связи", "на связи"],
  ["Как тебя зовут?", "Я Рюрик"],
  ["Что ты умеешь?", "план дня"],
  ["На каких языках ты говоришь?", "по-английски"],
  ["Ты говоришь по английски", "по-английски"],
  ["Говоришь по-английски?", "по-английски"],
  ["Который сейчас час?", "00:05"],
  ["Сколько времени в Москве?", "00:05"],
  ["Какая сегодня дата?", "1 января 2027"],
  ["Какой сегодня день недели?", "пятница"],
])("отвечает на короткую фразу «%s»", (text, reply) => {
  expect(quickReply(text, ctx, now)).toContain(reply);
});

it.each([
  "", "Привет, собери сводку", "Спасибо! А теперь покажи задачи", "Привет\nПроверь почту",
  "Ты на связи? Создай проект", "Ты не говоришь по-английски?", "Я сказал «привет»",
  "Что ты умеешь делать с документами?", "Сколько времени на согласование?",
  "Сколько времени в Лондоне?", "Напомни, какое сегодня число", "На каких языках говорит клиент?",
  "Какие у меня проекты и задачи?", "Какие у меня проекты просрочены?", "Открой проект Поставка",
  "Мой день", "Мои задачи", "Да", "Отмени", "Новый проект пока назовем его тестовый",
])("оставляет основному обработчику сообщение «%s»", (text) => {
  expect(quickReply(text, ctx, now)).toBeNull();
});

it("не перехватывает вопросы по выбранному документу", () => {
  const c = { ...ctx, document: { id: "doc" } as Entry };
  expect(quickReply("Какая сегодня дата?", c, now)).toBeNull();
  expect(quickReply("Какие у меня проекты?", c, now)).toBeNull();
});

it("в общем чате перечисляет только доступные активные проекты и не принимает тему за выбранный проект", () => {
  expect(quickReply("Какие у меня есть проекты?", ctx, now)).toBe("Активные проекты · 2\n• Поставка\n• Встреча");
  expect(quickReply("Какой проект открыт?", ctx, now)).toContain("общий чат");
  expect(quickReply("Мои проекты", { ...ctx, projects: [archive, hidden] }, now)).toContain("пока нет");
});

it("не раскрывает названия других проектов в текущей беседе", () => {
  const current = { ...ctx, projectId: own.id };
  expect(quickReply("В каком мы проекте?", current, now)).toBe("Открыт проект «Поставка».");
  expect(quickReply("Покажи мои проекты", current, now)).not.toMatch(/Встреча|Чужой|Закрытый|Внутренние/);
  expect(quickReply("Какой проект открыт?", { ...ctx, projectId: hidden.id }, now)).toContain("недоступен");
  expect(quickReply("Текущий проект", { ...ctx, projectId: archive.id }, now)).toContain("из архива");
});

it("ограничивает длину большого списка и показывает общее количество проектов", () => {
  const projects = Array.from({ length: 20 }, (_, i) => ({ ...own, id: String(i), name: "Проект " + i }));
  const reply = quickReply("Мои проекты", { ...ctx, projects }, now);
  expect(reply).toContain("· 20");
  expect(reply).not.toContain("Проект 12");
  expect(reply).toContain("Все проекты");
});
