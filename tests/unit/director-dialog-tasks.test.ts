import { describe, expect, it } from "vitest";
import { automaticTask, parse } from "@/lib/director/plan";
import type { Card, Context } from "@/lib/director/types";

const now = new Date("2027-01-02T10:00:00+03:00");
const context: Context = {
  me: "me", people: [
    { id: "me", name: "Алекс" },
    { id: "iv", name: "Иван Петров" },
    { id: "an", name: "Анна Смирнова" },
  ],
  projectId: null, topic: null, projects: [], records: [], tasks: [],
};
const draft = (text: string, previous: Card[] = [], c = context) =>
  parse(text, c, previous, Math.max(0, ...previous.map(i => i.n)), "speech", now, "coordinator");

describe("Поручение из разговора", () => {
  it.each([
    ["Рюрик, поставь задачу Ивану Петрову проверить смету завтра в 15:00", "iv", "Проверить смету", "2027-01-03", "15:00"],
    ["Мне надо позвонить клиенту завтра", "me", "Позвонить клиенту", "2027-01-03", ""],
    ["Давай поручим Ивану Петрову подготовить договор к пятнице", "iv", "Подготовить договор", "2027-01-08", ""],
    ["Поручи Анне Смирновой позвонить Ивану завтра", "an", "Позвонить Ивану", "2027-01-03", ""],
    ["Поставь задачу позвонить Ивану завтра", "me", "Позвонить Ивану", "2027-01-03", ""],
    ["Подготовь договор", "me", "Подготовь договор", "", ""],
    ["Поручи Ивану проверить смету завтра в пятнадцать", "iv", "Проверить смету", "2027-01-03", "15:00"],
    ["Поручи Ивану проверить смету завтра к пяти вечера", "iv", "Проверить смету", "2027-01-03", "17:00"],
  ])("подготавливает черновик по фразе «%s»", (text, assignee, title, date, time) => {
    const plan = draft(text);
    expect(plan.items).toMatchObject([{ kind: "task", title, assignee, date, time, quote: text, missing: [] }]);
    expect(automaticTask({op:"say", text, agent:"coordinator"}, plan.items, context)).toBeUndefined();
  });
  it("не выполняет автоматически даже прямую команду в режиме координатора", () => {
    const text = "Поставь мне задачу согласовать бюджет завтра";
    const { items } = draft(text);
    expect(items[0].direct).toBe(true);
    expect(automaticTask({op:"say", text, agent: "coordinator"}, items, context)).toBeUndefined();
    expect(automaticTask({op:"say", text, voice: true}, items, context)).toBeUndefined();
  });
  it("оставляет два отдельных поручения в одной фразе без знаков препинания", () => {
    const text = "Поручи Ивану проверить смету к пятнице и поручи Анне подготовить договор завтра в 15";
    const { items } = draft(text);
    expect(items).toMatchObject([
      { n: 1, title: "Проверить смету", assignee: "iv", date: "2027-01-08" },
      { n: 2, title: "Подготовить договор", assignee: "an", date: "2027-01-03", time: "15:00" },
    ]);
    expect(draft(text, items).items).toEqual(items);
  });
  it.each(["Поставь задачу Олегу проверить смету", "Поручи Олегу позвонить Ивану", "Поручи Ивану Сидорову проверить смету"])(
    "не подменяет неизвестного сотрудника другим участником разговора или руководителем — %s", text => {
      expect(draft(text).items[0]).toMatchObject({ assignee: null, missing: ["Исполнитель", "Срок"] });
    });
  it("не угадывает человека по одному имени, затем принимает полное имя и срок", () => {
    const c = { ...context, people: [...context.people, { id: "other", name: "Иван Сидоров" }] };
    const before = draft("Поручи Ивану проверить смету", [], c).items;
    expect(before[0].assignee).toBeNull();
    const who = draft("Исполнитель Иван Петров", before, c).items;
    expect(who).toMatchObject([{ id: before[0].id, title: "Проверить смету", assignee: "iv", missing: ["Срок"] }]);
    const deadline = draft("Завтра к 15", who, c);
    expect(deadline.items).toMatchObject([{ id: before[0].id, assignee: "iv", date: "2027-01-03", time: "15:00", missing: [] }]);
  });
  it("дополняет только требующее срока поручение при наличии личного черновика без даты", () => {
    const before = draft("Поставь мне проверить почту. Поручи Ивану подготовить договор").items;
    const dated = draft("Срок завтра в 15", before);
    expect(dated.items).toEqual([before[0], expect.objectContaining({ id: before[1].id, assignee: "iv", date: "2027-01-03", time: "15:00" })]);
  });
  it("обновляет один черновик, не теряя исходную формулировку или срок", () => {
    const before = draft("Поставь мне проверить смету").items;
    const who = draft("Исполнитель Иван Петров", before).items;
    const dated = draft("Срок завтра в 15", who).items;
    const result = draft("первую — Анне", dated);
    expect(result.items).toMatchObject([{
      id: before[0].id, n: 1, quote: before[0].quote, title: "Проверить смету", manual: true, direct: false,
      assignee: "an", date: "2027-01-03", time: "15:00", missing: [],
    }]);
  });
  it("уточняет номер при нескольких вариантах и меняет только названную карточку", () => {
    const before = draft("Поручи Анне сверить счета, а поручи Ивану проверить отчёт").items;
    for (const phrase of ["Срок завтра в 15", "Завтра к 15", "Исполнитель Иван Петров"]) {
      const result = draft(phrase, before);
      expect(result.items).toEqual(before);
      expect(result.changes).toContain("Уточните номер пункта.");
    }
    const reassigned = draft("Пункт 2 Анне Смирновой", before).items;
    const dated = draft("Пункт 2 завтра в 15", reassigned);
    expect(dated.items).toEqual([before[0], expect.objectContaining({ assignee: "an", date: "2027-01-03", time: "15:00" })]);
  });
  it("не раскрывает личный черновик и не меняет его из вопроса", () => {
    const before = draft("В личное купить подарок").items;
    for (const phrase of ["Исполнитель Иван Петров", "Первую Анне", "Пункт 1 завтра?", "Если успеем, первую Ивану"]) {
      expect(draft(phrase, before).items.filter(i => i.kind === "task")).toEqual(before);
    }
  });
  it.each([
    "Рюрик, поставь задачу Ивану проверить договор?",
    "Как поставить задачу Ивану проверить договор",
    "Если останется время, поручи Ивану составить смету",
    "Он сказал, поставь задачу Ивану проверить смету",
    "Пример, давай поручим Ивану проверить смету",
    "«Давай поручим Ивану проверить договор. Поставь мне позвонить клиенту»",
    "Не ставь задачу Ивану проверить договор",
    "Рюрик, не надо, поручи Ивану проверить договор",
    "Отмени задачу Ивану проверить смету",
  ])("не создаёт поручение по фразе «%s»", text => {
    expect(draft(text).items.some(i => i.kind === "task")).toBe(false);
    expect(parse(text, context, [], 0, "speech", now).items.some(i => i.kind === "task")).toBe(false);
  });
});
