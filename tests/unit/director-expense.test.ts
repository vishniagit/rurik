import { describe, expect, it } from "vitest";
import { eligible, namedProjects, parse } from "@/lib/director/plan";
import type { Context, Project } from "@/lib/director/types";
import { canRefine } from "@/server/director/reply";

const project = (id: string, name: string): Project => ({
  id, name, createdBy: "me", aliases: [], members: {}, goal: "", archived: false, clientId: null, dealId: null,
});
const ctx: Context = {
  me: "me", people: [{ id: "me", name: "Иван" }], tasks: [], records: [],
  projects: [project("test", "Тестовый"), project("one", "Проект 1"), project("day", "Проект 29")],
  projectId: "test", topic: "one",
};
const draft = (text: string, c = ctx) => parse(text, c, [], 0, "preview", new Date("2026-12-29T11:00:00Z"));

describe("Расходы в проекте", () => {
  it.each(["запиши что", "Запиши, что", "апиши что", "Запиши,", "Запомни, что"])(
    "показывает один факт для подтверждения и не заменяет цифры — %s", prefix => {
      const text = prefix + " по проекту были расходы 29 числа 20000 рублей";
      const result = draft(text);
      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({
        kind: "fact", projectId: "test", title: "По проекту были расходы 29 числа 20000 рублей",
        quote: text, date: "", time: "", missing: [], direct: false,
      });
      expect(canRefine(result.items[0])).toBe(false);
      expect(eligible(result.items[0], ctx)).toBe(false);
      expect(result.topic).toBe("test");
    },
  );
  it("сохраняет пробелы, копейки и дату, не подставляет месяц и год", () => {
    const text = "ЗАПИШИ, что по проекту были расходы 29 числа 20\u202f000,30 ₽";
    expect(draft(text).items[0]).toMatchObject({ title: "По проекту были расходы 29 числа 20\u202f000,30 ₽", kind: "fact" });
  });
  it("не выбирает другой проект по одному слову из описания расхода", () => {
    const projects = [...ctx.projects, project("hidden", "Закрытый проект"), project("cost", "Стенд расходов")];
    const text = "Запиши, что по проекту были расходы 29 декабря 2026 года 20 000 рублей";
    expect(namedProjects(text, projects)).toEqual([]);
    expect(draft(text, { ...ctx, projects }).items[0]).toMatchObject({
      projectId: "test", title: "По проекту были расходы 29 декабря 2026 года 20 000 рублей", missing: [],
    });
    expect(namedProjects("по проекту Стенд расходов", projects).map(p => p.id)).toEqual(["cost"]);
  });
  it.each(["1 числа 20 000 руб.", "1 декабря 20 000 рублей", "29.12.2026 1 рубль", "29 числа 1 000 ₽", "1 000 ₽"])(
    "дата и сумма не являются номером проекта — %s", value => {
      expect(namedProjects("по проекту " + value, ctx.projects)).toEqual([]);
      expect(namedProjects("по проекту были расходы " + value, ctx.projects)).toEqual([]);
    },
  );
  it.each(["Проект 1", "проекту 1", "проекту №1", "проекту № 1"])("сохраняет явное название %s", name => {
    expect(draft("Запиши, что по " + name + " были расходы 29 числа 20000 рублей").items[0])
      .toMatchObject({ projectId: "one", kind: "fact" });
  });
  it("спрашивает проект в общем чате и сохраняет проверку прав", () => {
    const text = "Запиши что по проекту были расходы 29 числа 20000 рублей";
    expect(draft(text, { ...ctx, projectId: null, topic: null }).items[0].missing).toContain("Проект");
    const projects = ctx.projects.map(p => ({ ...p, createdBy: "owner", members: { me: "read" as const } }));
    expect(draft(text, { ...ctx, projects }).items[0].missing).toContain("Нет права записи");
  });
  it("не превращает вопрос, поручение или условие в запись расхода", () => {
    expect(draft("По проекту были расходы 29 числа 20000 рублей?").questions).toHaveLength(1);
    expect(draft("Поставь мне проверить, что по проекту были расходы 29 числа 20000 рублей").items[0].kind).toBe("task");
    expect(draft("Если по проекту были расходы 29 числа 20000 рублей, проверь их").items[0].kind).not.toBe("fact");
    const text = "Запиши, по проекту были расходы 29 числа 20000 рублей, поставь мне сверить чек";
    expect(draft(text).items.map(i => i.kind)).toEqual(["fact", "task"]);
  });
});
