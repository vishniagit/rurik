import { describe, expect, it } from "vitest";
import { amend, automaticTask, parse } from "@/lib/director/plan";
import { taskDialog } from "@/lib/director/task-dialog";
import { confirmableSpeech, discussedTasks, taskDictation } from "@/lib/director/voice-tasks";
import type { Card, Context } from "@/lib/director/types";

const now = new Date("2027-01-02T10:00:00+03:00");
const c: Context = {
  me: "a", people: [
    { id: "a", name: "Алекс" }, { id: "b", name: "Иван Петров" }, { id: "c", name: "Анна Смирнова" },
  ], tasks: [], records: [], projects: [], projectId: null, topic: null,
};
const say = (text: string, before: Card[] = [], context = c) =>
  parse(text, context, before, Math.max(0, ...before.map(i => i.n)), crypto.randomUUID(), now);

describe("Поручение в обычном разговоре с Рюриком", () => {
  it("дополняет именно обсуждаемый черновик, не трогает прежние и не отправляет до подтверждения", () => {
    const old = say("Поручи Анне сверить счета. Поставь мне задачу купить папки").items;
    const text = "Рюрик, нам нужно проверить смету.";
    const start = say(text, old).items;
    const id = start[2].id;
    expect(start[2]).toMatchObject({ title: "Проверить смету", assignee: null, missing: ["Исполнитель", "Срок"] });
    expect(taskDialog(start, old, c)?.spoken).toContain("Кому поручить?");
    const named = say("Ивану Петрову.", start).items;
    expect(named[2]).toMatchObject({ id, assignee: "b", missing: ["Срок"] });
    expect(taskDialog(named, start, c)?.spoken).toContain("Когда нужен результат?");
    expect(discussedTasks(start, named)).toEqual([]);
    const ready = say("Завтра в пятнадцать.", named).items;
    expect(ready).toEqual([...old, expect.objectContaining({ id, quote: text, title: "Проверить смету",
      assignee: "b", date: "2027-01-03", time: "15:00", missing: [], source: start[2].source })]);
    const speech = taskDialog(ready, named, c)!.spoken;
    for (const word of ["Иван Петров", "15:00", "CRM", "Я поручил", "Подтверждаю"]) expect(speech).toContain(word);
    expect(automaticTask({op: "say", text}, [ready[2]], c)).toBeUndefined();
    const discussed = discussedTasks(named, ready);
    expect(confirmableSpeech(discussed, ready, ready.map(i => i.id))).toEqual([id]);
    const changed = say("Нет, лучше Анне Смирновой", ready).items;
    expect(changed[2].assignee).toBe("c");
    expect(say("Не Ивану, а Анне", ready).items[2].assignee).toBe("c");
    expect(confirmableSpeech(discussed, changed, [id])).toEqual([]);
    expect(say("Отмена", changed).items).toEqual(old);
  });

  it("уточняет при совпадении имён и не создаёт заметку из незнакомой фамилии", () => {
    const both = { ...c, people: [...c.people, { id: "d", name: "Иван Сидоров" }] };
    const start = say("Нужно подготовить договор к пятнице", [], both).items;
    for (const who of ["Ивану", "Ивану Краснову", "Олегу", "Олегу Котову"]) {
      const ask = say(who, start, both);
      expect(ask.items).toMatchObject([{ id: start[0].id, assignee: null, missing: ["Исполнитель"] }]);
      expect(ask.changes[0]).toContain("фамилию");
      expect(say("Иван Петров", ask.items, both).items).toMatchObject([
        { id: start[0].id, assignee: "b", date: "2027-01-08", missing: [] },
      ]);
    }
  });

  it.each(["Ивану Петрову, завтра к 15", "Завтра к 15, Ивану Петрову", "Исполнитель Иван Петров, срок завтра в 15"])(
    "принимает имя и срок в одном ответе «%s»", text => {
      const start = say("Поставь задачу проверить смету").items;
      expect(say(text, start).items).toMatchObject([
        { id: start[0].id, assignee: "b", date: "2027-01-03", time: "15:00", missing: [] },
      ]);
    });

  it.each(["Пусть Иван проверит смету завтра", "Ивану надо проверить смету завтра", "Нужно, чтобы Иван проверил смету завтра",
    "Попроси Ивана Петрова проверить смету завтра", "Давай поручим Ивану проверить смету завтра"])(
    "понимает готовое поручение «%s» и ждёт подтверждения", text => {
      expect(taskDictation(text)).toBe(text);
      const {items} = say(text);
      expect(items).toMatchObject([{ title: "Проверить смету", date: "2027-01-03", assignee: "b", missing: [], direct: false }]);
      expect(automaticTask({op: "say", text}, items, c)).toBeUndefined();
      expect(amend(items[0], { title: "Другой текст" }, c).dialogTurn).toBeUndefined();
    });

  it("не подставляет сегодняшний день и не принимает короткое согласие за подтверждение", () => {
    const first = say("Пусть Иван проверит смету").items;
    const time = say("В пятнадцать", first).items;
    expect(time).toMatchObject([{ time: "15:00", date: "", missing: ["Срок"] }]);
    const ready = say("Завтра", time).items;
    expect(ready).toMatchObject([{ time: "15:00", date: "2027-01-03", missing: [] }]);
    expect(discussedTasks(ready, say("Да", ready).items)).toEqual([]);
  });

  it("после смены темы не назначает сотрудника по одному имени", () => {
    const start = say("Нужно согласовать бюджет").items;
    const answer = say("Какие у меня задачи?", start).items;
    expect(say("Анне Смирновой", answer).items[0].assignee).toBeNull();
    expect(say("Мне нужно согласовать бюджет").items[0].assignee).toBe("a");
  });

  it("понимает вводные слова, не произносит служебные номера и уточняет только недостающий срок", () => {
    const start = say("Рюрик, хорошо, тогда нужно проверить смету").items;
    expect(start).toMatchObject([{ title: "Проверить смету", assignee: null }]);
    const assigned = say("Это будет Иван Петров", start).items;
    const ready = say("Результат нужен к пятнице", assigned).items;
    expect(ready).toMatchObject([{ id: start[0].id, assignee: "b", date: "2027-01-08", missing: [] }]);
    expect(taskDialog(ready, assigned, c)?.spoken).not.toContain("Пункт");
  });

  it.each(["Нужно ли проверить смету?", "Мы обсуждали, кому поручить договор", "Не надо проверять смету",
    "Если останется время, поручим Ивану договор", "Нужно обсудить, как проверить договор",
    "Нужно было проверить смету", "Надо бы проверить смету", "Он сказал, что нужно проверить договор",
    "«Нужно согласовать договор»", "Что у меня на контроле?"])("не оформляет задачу по реплике «%s»", text => {
    expect(say(text).items.some(i => i.kind === "task")).toBe(false);
  });
});
